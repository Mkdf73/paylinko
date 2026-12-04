import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.deps import current_seller
from app.models import Order, OrderStatus, Product, User
from app.money import exponent
from app.schemas import ProductOut, PublicProductOut
from app.slugs import unique_slug
from app.storage import IMAGE_TYPES, PRODUCT_TYPES, get_storage, safe_display_name, save_upload

router = APIRouter(tags=["produits"])

MAX_PRICE = 10**12


def cover_url(p: Product) -> str | None:
    return f"/api/public/covers/{p.cover_path.split('/', 1)[1]}" if p.cover_path else None


def to_out(p: Product, sales: int = 0) -> ProductOut:
    out = ProductOut.model_validate(p)
    out.cover_url = cover_url(p)
    out.sales_count = sales
    return out


def _validate(name: str | None, price: int | None) -> None:
    if name is not None and not (2 <= len(name.strip()) <= 140):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Le nom doit faire entre 2 et 140 caractères")
    if price is not None and not (0 < price <= MAX_PRICE):
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Prix invalide")


def _owned(db: Session, seller: User, product_id: uuid.UUID) -> Product:
    p = db.get(Product, product_id)
    if p is None or p.seller_id != seller.id:  # un vendeur ne voit que ses produits
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Produit introuvable")
    return p


@router.get("/api/seller/products", response_model=list[ProductOut])
def list_products(seller: User = Depends(current_seller), db: Session = Depends(get_db)):
    products = db.scalars(select(Product).where(Product.seller_id == seller.id).order_by(Product.created_at.desc())).all()
    counts = dict(
        db.execute(
            select(Order.product_id, func.count()).where(Order.seller_id == seller.id, Order.status == OrderStatus.SUCCESS).group_by(Order.product_id)
        ).all()
    )
    return [to_out(p, counts.get(p.id, 0)) for p in products]


@router.post("/api/seller/products", response_model=ProductOut, status_code=201)
async def create_product(
    name: str = Form(...),
    price: int = Form(..., description="Prix en unité mineure de la devise (entier)"),
    description: str = Form(""),
    currency: str | None = Form(None),
    is_active: bool = Form(True),
    cover: UploadFile | None = File(None),
    file: UploadFile | None = File(None),
    seller: User = Depends(current_seller),
    db: Session = Depends(get_db),
):
    _validate(name, price)
    # Le versement se fait dans la devise du vendeur : le produit est vendu dans cette devise.
    cur = (currency or seller.currency).upper()
    if cur != seller.currency:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, f"La devise du produit doit être celle de votre compte de versement ({seller.currency})")
    if price % (10 ** exponent(cur)) != 0:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Le prix doit être un montant entier dans la devise")
    s = get_settings()
    p = Product(seller_id=seller.id, name=name.strip(), description=description.strip()[:5000], price=price, currency=cur, slug=unique_slug(name), is_active=is_active)
    if cover is not None and cover.filename:
        p.cover_path, _ = await save_upload(cover, "covers", IMAGE_TYPES, s.max_cover_mb)
    if file is not None and file.filename:
        p.file_path, p.file_size = await save_upload(file, "products", PRODUCT_TYPES, s.max_product_file_mb)
        p.file_name = safe_display_name(file.filename, "fichier")
    db.add(p)
    db.commit()
    return to_out(p)


@router.patch("/api/seller/products/{product_id}", response_model=ProductOut)
async def update_product(
    product_id: uuid.UUID,
    name: str | None = Form(None),
    price: int | None = Form(None),
    description: str | None = Form(None),
    is_active: bool | None = Form(None),
    cover: UploadFile | None = File(None),
    file: UploadFile | None = File(None),
    seller: User = Depends(current_seller),
    db: Session = Depends(get_db),
):
    p = _owned(db, seller, product_id)
    _validate(name, price)
    s = get_settings()
    storage = get_storage()
    if name is not None:
        p.name = name.strip()
    if price is not None:
        if price % (10 ** exponent(p.currency)) != 0:
            raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "Le prix doit être un montant entier dans la devise")
        p.price = price
    if description is not None:
        p.description = description.strip()[:5000]
    if is_active is not None:
        p.is_active = is_active
    if cover is not None and cover.filename:
        old = p.cover_path
        p.cover_path, _ = await save_upload(cover, "covers", IMAGE_TYPES, s.max_cover_mb)
        if old:
            storage.delete(old)
    if file is not None and file.filename:
        # L'ancien fichier est conservé : les acheteurs précédents peuvent encore le télécharger.
        p.file_path, p.file_size = await save_upload(file, "products", PRODUCT_TYPES, s.max_product_file_mb)
        p.file_name = safe_display_name(file.filename, "fichier")
    db.commit()
    sales = db.scalar(select(func.count()).where(Order.product_id == p.id, Order.status == OrderStatus.SUCCESS)) or 0
    return to_out(p, sales)


@router.delete("/api/seller/products/{product_id}", status_code=204)
def delete_product(product_id: uuid.UUID, seller: User = Depends(current_seller), db: Session = Depends(get_db)):
    p = _owned(db, seller, product_id)
    if db.scalar(select(func.count()).where(Order.product_id == p.id)):
        raise HTTPException(status.HTTP_409_CONFLICT, "Ce produit a déjà des commandes : désactivez-le plutôt que de le supprimer.")
    storage = get_storage()
    for key in (p.cover_path, p.file_path):
        if key:
            storage.delete(key)
    db.delete(p)
    db.commit()


@router.get("/api/public/products/{slug}", response_model=PublicProductOut)
def public_product(slug: str, db: Session = Depends(get_db)):
    p = db.scalar(select(Product).where(Product.slug == slug))
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Produit introuvable")
    seller = db.get(User, p.seller_id)
    return PublicProductOut(
        slug=p.slug,
        name=p.name,
        description=p.description,
        price=p.price,
        currency=p.currency,
        currency_exponent=exponent(p.currency),
        cover_url=cover_url(p),
        seller_name=seller.full_name,
        file_name=p.file_name,
        file_size=p.file_size,
        available=p.is_active and not seller.is_blocked and bool(p.file_path),
    )


@router.get("/api/public/covers/{name}", include_in_schema=False)
def public_cover(name: str):
    try:
        path = get_storage().path(f"covers/{name}")
    except ValueError as e:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Image introuvable") from e
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Image introuvable")
    return FileResponse(path, headers={"Cache-Control": "public, max-age=86400", "X-Content-Type-Options": "nosniff"})
