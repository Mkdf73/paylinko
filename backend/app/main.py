from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.routers import admin, auth, config, me, payments, products, seller

settings = get_settings()

app = FastAPI(
    title="PayLinko API",
    version="1.0.0",
    description="Vente de produits digitaux payés par Mobile Money. Montants en unités mineures (entiers).",
    docs_url="/docs",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Authorization", "Content-Type"],
)

for r in (auth.router, me.router, config.router, products.router, payments.router, seller.router, admin.router):
    app.include_router(r)


@app.get("/api/health", tags=["health"])
def health():
    return {"status": "ok", "provider": settings.payment_provider}
