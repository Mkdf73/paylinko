import { ExternalLink, FileText, ImageIcon, Package, Pencil, Plus, Trash2 } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Alert, CopyButton, EmptyState, Field, Modal, PageHeader, PageLoader, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDocumentTitle } from "@/lib/hooks";
import { exponentOf, formatMoney, formatSize, toMajorInput, toMinor } from "@/lib/money";
import type { Product } from "@/lib/types";

const DEMO = import.meta.env.VITE_DEMO === "1";

/** Lien public du produit (dans l'aperçu, l'application tourne avec un routage par #). */
export function productUrl(slug: string) {
  return DEMO ? `${window.location.origin}${window.location.pathname}#/p/${slug}` : `${window.location.origin}/p/${slug}`;
}

export default function Products() {
  useDocumentTitle("Mes produits");
  const { user } = useAuth();
  const [products, setProducts] = useState<Product[] | null>(null);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [error, setError] = useState("");
  const [toDelete, setToDelete] = useState<Product | null>(null);

  const load = () => api<Product[]>("/api/seller/products").then(setProducts).catch((e: Error) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  const toggle = async (p: Product) => {
    const form = new FormData();
    form.append("is_active", String(!p.is_active));
    try {
      const updated = await api<Product>(`/api/seller/products/${p.id}`, { method: "PATCH", form });
      setProducts((list) => list?.map((x) => (x.id === p.id ? updated : x)) ?? null);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const remove = async () => {
    if (!toDelete) return;
    try {
      await api(`/api/seller/products/${toDelete.id}`, { method: "DELETE" });
      setProducts((list) => list?.filter((x) => x.id !== toDelete.id) ?? null);
      setToDelete(null);
    } catch (e) {
      setError((e as Error).message);
      setToDelete(null);
    }
  };

  return (
    <>
      <PageHeader
        title="Mes produits"
        subtitle="Ajoutez vos produits digitaux et partagez leur lien."
        actions={
          <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" aria-hidden="true" /> Ajouter un produit
          </button>
        }
      />
      {error && (
        <div className="mb-4">
          <Alert>{error}</Alert>
        </div>
      )}

      {!products ? (
        <PageLoader />
      ) : products.length === 0 ? (
        <div className="card">
          <EmptyState
            icon={<Package className="h-6 w-6" aria-hidden="true" />}
            title="Aucun produit pour l'instant"
            text="Ajoutez votre premier ebook, formation ou template : vous obtiendrez un lien à partager."
            action={
              <button type="button" className="btn-primary" onClick={() => setEditing("new")}>
                Ajouter un produit
              </button>
            }
          />
        </div>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {products.map((p) => (
            <li key={p.id} className="card flex flex-col overflow-hidden">
              <div className="relative aspect-[16/9] bg-ink">
                {p.cover_url ? (
                  <img src={p.cover_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <div className="flex h-full items-center justify-center">
                    <FileText className="h-10 w-10 text-acid" aria-hidden="true" />
                  </div>
                )}
                <span className="absolute left-3 top-3">
                  <StatusBadge status={p.is_active ? "active" : "inactive"} />
                </span>
              </div>
              <div className="flex flex-1 flex-col p-4">
                <h2 className="truncate text-base font-semibold">{p.name}</h2>
                <p className="tabular font-display text-lg font-bold">{formatMoney(p.price, p.currency, exponentOf(p.currency))}</p>
                <p className="mt-1 text-xs text-muted">
                  {p.sales_count} vente{p.sales_count > 1 ? "s" : ""} · {p.file_name ? `${p.file_name} (${formatSize(p.file_size)})` : "aucun fichier"}
                </p>
                {!p.file_name && <p className="mt-2 text-xs font-medium text-wait-fg">Ajoutez un fichier pour pouvoir vendre ce produit.</p>}

                <div className="mt-4 flex items-center gap-2 rounded-ctl bg-surface p-2">
                  <code className="min-w-0 flex-1 truncate px-1 text-xs">{productUrl(p.slug).replace(/^https?:\/\//, "")}</code>
                  <CopyButton value={productUrl(p.slug)} label="Copier le lien" className="shrink-0 px-3" />
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <label className="flex min-h-touch cursor-pointer items-center gap-2 text-sm">
                    <input type="checkbox" className="h-5 w-5 accent-primary" checked={p.is_active} onChange={() => toggle(p)} />
                    {p.is_active ? "En vente" : "Désactivé"}
                  </label>
                  <div className="ml-auto flex gap-1">
                    <a href={DEMO ? `#/p/${p.slug}` : `/p/${p.slug}`} {...(DEMO ? {} : { target: "_blank", rel: "noreferrer" })} className="btn-ghost px-3" aria-label={`Voir la page de ${p.name}`}>
                      <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    </a>
                    <button type="button" className="btn-ghost px-3" onClick={() => setEditing(p)} aria-label={`Modifier ${p.name}`}>
                      <Pencil className="h-4 w-4" aria-hidden="true" />
                    </button>
                    <button type="button" className="btn-ghost px-3 text-bad-fg" onClick={() => setToDelete(p)} aria-label={`Supprimer ${p.name}`}>
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {editing && user && (
        <ProductForm
          product={editing === "new" ? null : editing}
          currency={user.currency}
          onClose={() => setEditing(null)}
          onSaved={(saved) => {
            setProducts((list) => {
              const l = list ?? [];
              return l.some((x) => x.id === saved.id) ? l.map((x) => (x.id === saved.id ? saved : x)) : [saved, ...l];
            });
            setEditing(null);
          }}
        />
      )}

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title="Supprimer ce produit ?">
        <p className="text-sm text-muted">« {toDelete?.name} » sera supprimé définitivement. Un produit qui a déjà des commandes ne peut qu&apos;être désactivé.</p>
        <div className="mt-6 flex gap-2">
          <button type="button" className="btn-ghost flex-1" onClick={() => setToDelete(null)}>
            Annuler
          </button>
          <button type="button" className="btn-danger flex-1" onClick={remove}>
            Supprimer
          </button>
        </div>
      </Modal>
    </>
  );
}

function ProductForm({ product, currency, onClose, onSaved }: { product: Product | null; currency: string; onClose: () => void; onSaved: (p: Product) => void }) {
  const exp = exponentOf(product?.currency ?? currency);
  const [name, setName] = useState(product?.name ?? "");
  const [price, setPrice] = useState(product ? toMajorInput(product.price, exp).replace(/\.0+$/, "") : "");
  const [description, setDescription] = useState(product?.description ?? "");
  const [cover, setCover] = useState<File | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const minor = toMinor(price, exp);
    if (name.trim().length < 2) errs.name = "Donnez un nom à votre produit.";
    if (minor === null || minor <= 0 || minor % 10 ** exp !== 0) errs.price = "Indiquez un prix entier (sans centimes).";
    if (cover && cover.size > 5 * 1024 * 1024) errs.cover = "Image trop lourde (5 Mo max).";
    if (!product && !file) errs.file = "Ajoutez le fichier que vos clients recevront.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    const form = new FormData();
    form.append("name", name.trim());
    form.append("price", String(minor));
    form.append("description", description);
    if (cover) form.append("cover", cover);
    if (file) form.append("file", file);
    setBusy(true);
    setError("");
    try {
      const saved = product
        ? await api<Product>(`/api/seller/products/${product.id}`, { method: "PATCH", form })
        : await api<Product>("/api/seller/products", { form });
      onSaved(saved);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <Modal open onClose={onClose} title={product ? "Modifier le produit" : "Ajouter un produit"} wide>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Nom du produit" error={errors.name}>
          {(id) => <input id={id} className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ex. Guide pour lancer son business en ligne" />}
        </Field>
        <Field label={`Prix (${product?.currency ?? currency})`} error={errors.price}>
          {(id) => <input id={id} className="field tabular" inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="5000" />}
        </Field>
        <Field label="Description">
          {(id) => <textarea id={id} className="field min-h-[110px] py-3" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Ce que l'acheteur va apprendre ou recevoir." />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Image de couverture" error={errors.cover} hint="JPG, PNG ou WebP, 5 Mo max.">
            {(id) => (
              <label htmlFor={id} className="flex min-h-[88px] cursor-pointer flex-col items-center justify-center gap-1 rounded-ctl border-2 border-dashed border-line p-3 text-center text-sm hover:bg-surface">
                <ImageIcon className="h-5 w-5 text-muted" aria-hidden="true" />
                <span className="max-w-full truncate">{cover?.name ?? (product?.cover_url ? "Remplacer l'image" : "Choisir une image")}</span>
                <input id={id} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={(e) => setCover(e.target.files?.[0] ?? null)} />
              </label>
            )}
          </Field>
          <Field label="Fichier livré" error={errors.file} hint="PDF, ZIP, EPUB, MP3, MP4, DOCX… 100 Mo max.">
            {(id) => (
              <label htmlFor={id} className="flex min-h-[88px] cursor-pointer flex-col items-center justify-center gap-1 rounded-ctl border-2 border-dashed border-line p-3 text-center text-sm hover:bg-surface">
                <FileText className="h-5 w-5 text-muted" aria-hidden="true" />
                <span className="max-w-full truncate">{file?.name ?? product?.file_name ?? "Choisir le fichier"}</span>
                <input id={id} type="file" className="sr-only" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
              </label>
            )}
          </Field>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="flex gap-2 pt-2">
          <button type="button" className="btn-ghost flex-1" onClick={onClose}>
            Annuler
          </button>
          <button type="submit" className="btn-primary flex-1" disabled={busy}>
            {busy ? <Spinner /> : product ? "Enregistrer" : "Créer le produit"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
