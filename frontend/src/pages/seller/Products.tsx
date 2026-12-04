import { Copy, ExternalLink, FileText, MoreHorizontal, Pencil, Plus, Trash2, Upload, X, Check } from "lucide-react";
import { useEffect, useMemo, useState, type DragEvent, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Alert, EmptyState, Modal, PageHeader, PageLoader, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDocumentTitle } from "@/lib/hooks";
import { exponentOf, formatAmount, formatDate, formatMoney, formatSize, toMajorInput, toMinor } from "@/lib/money";
import type { Product } from "@/lib/types";

const DEMO = import.meta.env.VITE_DEMO === "1";
const COMMISSION = 0.1;

/** Lien public du produit (dans l'aperçu, l'application tourne avec un routage par #). */
export function productUrl(slug: string) {
  return DEMO ? `${window.location.origin}${window.location.pathname}#/p/${slug}` : `${window.location.origin}/p/${slug}`;
}

function publicHref(slug: string) {
  return DEMO ? { href: `#/p/${slug}` } : { href: `/p/${slug}`, target: "_blank", rel: "noreferrer" };
}

/** Commission arrondie à l'unité supérieure au profit de PayLinko (même règle que le backend). */
function netOf(priceMinor: number, exp: number) {
  const unit = 10 ** exp;
  const commission = Math.min(priceMinor, Math.ceil((priceMinor * COMMISSION) / unit) * unit);
  return { commission, net: priceMinor - commission };
}

function CopyIcon({ value }: { value: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="icon-btn h-10 min-h-0 w-10 min-w-0"
      aria-label="Copier le lien"
      title="Copier le lien"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
        } catch {
          /* presse-papiers refusé */
        }
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? <Check className="h-4 w-4 text-ok-fg" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
    </button>
  );
}

function useProducts() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [error, setError] = useState("");
  const load = () => api<Product[]>("/api/seller/products").then(setProducts).catch((e: Error) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  return { products, setProducts, error, setError, reload: load };
}

/* ------------------------------------------------------------------ Liste */

export default function Products() {
  useDocumentTitle("Liens de paiement");
  const { products, setProducts, error, setError } = useProducts();
  const [toDelete, setToDelete] = useState<Product | null>(null);
  const navigate = useNavigate();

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
    } catch (e) {
      setError((e as Error).message);
    }
    setToDelete(null);
  };

  return (
    <>
      <PageHeader
        title="Liens de paiement"
        subtitle="Créez un lien pour chaque produit digital et partagez-le à vos clients."
        actions={
          <Link to="/vendeur/produits/creer" className="btn-primary">
            <Plus className="h-4 w-4" aria-hidden="true" /> Créer un lien
          </Link>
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
            icon={<FileText className="h-5 w-5" aria-hidden="true" />}
            title="Aucun lien de paiement"
            text="Ajoutez votre premier ebook, formation ou template : vous obtiendrez un lien à partager."
            action={
              <Link to="/vendeur/produits/creer" className="btn-primary">
                Créer un lien
              </Link>
            }
          />
        </div>
      ) : (
        <>
          {/* Tableau (ordinateur / tablette) */}
          <div className="card hidden overflow-x-auto md:block">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th className="px-4 py-3 font-medium">Produit</th>
                  <th className="px-4 py-3 font-medium">Statut</th>
                  <th className="px-4 py-3 font-medium">Ventes</th>
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 text-right font-medium">Montant</th>
                  <th className="w-36 px-4 py-3"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr key={p.id} className="cursor-pointer border-b border-line last:border-0 hover:bg-surface" onClick={() => navigate(`/vendeur/produits/${p.id}`)}>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {p.cover_url ? <img src={p.cover_url} alt="" className="h-10 w-10 shrink-0 rounded-md object-cover" /> : <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-surface"><FileText className="h-4 w-4 text-muted" aria-hidden="true" /></span>}
                        <Link to={`/vendeur/produits/${p.id}`} className="font-medium hover:underline" onClick={(e) => e.stopPropagation()}>
                          {p.name}
                        </Link>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={p.is_active ? "active" : "inactive"} />
                    </td>
                    <td className="tabular px-4 py-3">{p.sales_count}</td>
                    <td className="tabular whitespace-nowrap px-4 py-3">{formatDate(p.created_at)}</td>
                    <td className="tabular whitespace-nowrap px-4 py-3 text-right font-medium">{formatMoney(p.price, p.currency, exponentOf(p.currency))}</td>
                    <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex justify-end gap-1.5">
                        <CopyIcon value={productUrl(p.slug)} />
                        <RowMenu p={p} onToggle={() => toggle(p)} onDelete={() => setToDelete(p)} />
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cartes (téléphone) */}
          <ul className="space-y-3 md:hidden">
            {products.map((p) => (
              <li key={p.id} className="card p-4">
                <div className="flex items-start gap-3">
                  {p.cover_url ? <img src={p.cover_url} alt="" className="h-14 w-14 shrink-0 rounded-md object-cover" /> : <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-md bg-surface"><FileText className="h-5 w-5 text-muted" aria-hidden="true" /></span>}
                  <div className="min-w-0 flex-1">
                    <Link to={`/vendeur/produits/${p.id}`} className="block truncate font-medium">
                      {p.name}
                    </Link>
                    <p className="tabular mt-0.5 text-sm">{formatMoney(p.price, p.currency, exponentOf(p.currency))}</p>
                    <div className="mt-1.5 flex items-center gap-2 text-xs text-muted">
                      <StatusBadge status={p.is_active ? "active" : "inactive"} /> {p.sales_count} vente{p.sales_count > 1 ? "s" : ""}
                    </div>
                  </div>
                </div>
                <div className="mt-3 flex items-center gap-2">
                  <code className="min-w-0 flex-1 truncate rounded-ctl border border-line px-3 py-2.5 text-xs">{productUrl(p.slug).replace(/^https?:\/\//, "")}</code>
                  <CopyIcon value={productUrl(p.slug)} />
                  <RowMenu p={p} onToggle={() => toggle(p)} onDelete={() => setToDelete(p)} />
                </div>
              </li>
            ))}
          </ul>
        </>
      )}

      <Modal open={!!toDelete} onClose={() => setToDelete(null)} title="Supprimer ce lien ?">
        <p className="text-sm text-muted">« {toDelete?.name} » sera supprimé définitivement. Un lien qui a déjà des commandes ne peut qu&apos;être désactivé.</p>
        <div className="mt-6 flex gap-2">
          <button type="button" className="btn-ghost flex-1 rounded-full" onClick={() => setToDelete(null)}>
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

/** Menu « … » d'une ligne. */
function RowMenu({ p, onToggle, onDelete }: { p: Product; onToggle: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [open]);
  return (
    <div className="relative">
      <button
        type="button"
        className="icon-btn h-10 min-h-0 w-10 min-w-0"
        aria-label={`Actions pour ${p.name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((o) => !o);
        }}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-20 mt-1 w-52 overflow-hidden rounded-ctl border border-line bg-surface-card py-1 text-sm shadow-lg">
          <a role="menuitem" {...publicHref(p.slug)} className="flex min-h-touch items-center gap-2 px-3 hover:bg-surface">
            <ExternalLink className="h-4 w-4" aria-hidden="true" /> Voir la page
          </a>
          <Link role="menuitem" to={`/vendeur/produits/${p.id}/modifier`} className="flex min-h-touch items-center gap-2 px-3 hover:bg-surface">
            <Pencil className="h-4 w-4" aria-hidden="true" /> Modifier
          </Link>
          <button role="menuitem" type="button" onClick={onToggle} className="flex min-h-touch w-full items-center gap-2 px-3 text-left hover:bg-surface">
            <span className={`h-2 w-2 rounded-full ${p.is_active ? "bg-muted" : "bg-brand"}`} aria-hidden="true" /> {p.is_active ? "Désactiver" : "Activer"}
          </button>
          <button role="menuitem" type="button" onClick={onDelete} className="flex min-h-touch w-full items-center gap-2 px-3 text-left text-bad-fg hover:bg-surface">
            <Trash2 className="h-4 w-4" aria-hidden="true" /> Supprimer
          </button>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ Fiche */

export function ProductDetail() {
  const { id = "" } = useParams();
  const { products, error } = useProducts();
  const p = products?.find((x) => x.id === id);
  useDocumentTitle(p?.name ?? "Lien de paiement");
  if (error) return <Alert>{error}</Alert>;
  if (!products) return <PageLoader />;
  if (!p) return <Alert>Ce lien n&apos;existe pas.</Alert>;
  const url = productUrl(p.slug);
  const rows: [string, ReactNode][] = [
    ["Statut", <StatusBadge key="s" status={p.is_active ? "active" : "inactive"} />],
    ["Montant du produit", <span key="m" className="tabular">{formatMoney(p.price, p.currency, exponentOf(p.currency))}</span>],
    ["Vous recevez par vente", <span key="n" className="tabular">{formatMoney(netOf(p.price, exponentOf(p.currency)).net, p.currency, exponentOf(p.currency))} (90 %)</span>],
    ["Description", p.description || "—"],
    ["Fichier livré", p.file_name ? `${p.file_name} · ${formatSize(p.file_size)}` : "Aucun fichier"],
    ["Ventes", String(p.sales_count)],
    ["Date de création", formatDate(p.created_at)],
  ];
  return (
    <div className="max-w-3xl">
      <PageHeader title="Lien de paiement" subtitle="Copiez et partagez ce lien pour commencer à recevoir des paiements." />
      <p className="text-[15px] font-medium">{p.name}</p>
      <div className="mt-3 flex items-center gap-2">
        <code className="min-w-0 max-w-sm flex-1 truncate rounded-ctl border border-line px-3 py-2.5 text-sm font-medium shadow-[0_1px_2px_rgba(0,0,0,0.04)]">{url.replace(/^https?:\/\//, "")}</code>
        <CopyIcon value={url} />
        <a {...publicHref(p.slug)} className="icon-btn h-10 min-h-0 w-10 min-w-0" aria-label="Voir la page publique" title="Voir la page publique">
          <ExternalLink className="h-4 w-4" aria-hidden="true" />
        </a>
        <Link to={`/vendeur/produits/${p.id}/modifier`} className="icon-btn h-10 min-h-0 w-10 min-w-0" aria-label="Modifier" title="Modifier">
          <Pencil className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      <h2 className="mt-12 font-sans text-base font-semibold">Général</h2>
      <p className="mt-1 text-sm text-muted">Détail du lien de paiement.</p>
      <dl className="mt-5 border-t border-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 border-b border-line py-5 text-sm sm:grid-cols-[240px_1fr]">
            <dt className="font-medium">{k}</dt>
            <dd className="min-w-0 whitespace-pre-line text-ink/85">{v}</dd>
          </div>
        ))}
      </dl>

      <h2 className="mt-10 font-sans text-base font-semibold">Images</h2>
      <p className="mt-1 text-sm text-muted">Photo du produit associée au lien de paiement.</p>
      {p.cover_url ? <img src={p.cover_url} alt={`Visuel de ${p.name}`} className="mt-4 h-36 w-52 rounded-ctl object-cover" /> : <p className="mt-4 text-sm text-muted">Aucune image.</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ Création / modification */

function Dropzone({ id, title, hint, accept, file, onFile }: { id: string; title: string; hint: string; accept?: string; file: File | null; onFile: (f: File | null) => void }) {
  const [over, setOver] = useState(false);
  const preview = useMemo(() => (file && file.type.startsWith("image/") ? URL.createObjectURL(file) : null), [file]);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files?.[0];
    if (f) onFile(f);
  };
  return (
    <div>
      <label htmlFor={id} className={`dropzone ${over ? "bg-surface" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={onDrop}>
        <span className="mb-2 flex h-10 w-10 items-center justify-center rounded-full border border-line">
          <Upload className="h-4 w-4" aria-hidden="true" />
        </span>
        <span className="text-sm font-medium">{title}</span>
        <span className="text-xs text-ink/80">{hint}</span>
        <input id={id} type="file" accept={accept} className="sr-only" onChange={(e) => onFile(e.target.files?.[0] ?? null)} />
      </label>
      {file && (
        <div className="mt-3 flex w-fit items-center gap-3">
          {preview ? <img src={preview} alt="" className="h-20 w-20 rounded-md object-cover" /> : <span className="flex h-12 w-12 items-center justify-center rounded-md bg-surface"><FileText className="h-5 w-5 text-muted" aria-hidden="true" /></span>}
          <div className="min-w-0">
            <p className="max-w-[220px] truncate text-sm">{file.name}</p>
            <p className="text-xs text-muted">{formatSize(file.size)}</p>
          </div>
          <button type="button" onClick={() => onFile(null)} className="flex min-h-touch min-w-touch items-center justify-center rounded-full hover:bg-surface" aria-label={`Retirer ${file.name}`}>
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Calculateur : ce que le vendeur reçoit pour un prix donné. */
function Calculator({ open, onClose, currency, initial, onApply }: { open: boolean; onClose: () => void; currency: string; initial: string; onApply: (price: string) => void }) {
  const exp = exponentOf(currency);
  const [price, setPrice] = useState(initial);
  useEffect(() => setPrice(initial), [initial, open]);
  const minor = toMinor(price, exp);
  const r = minor && minor > 0 ? netOf(minor, exp) : null;
  return (
    <Modal open={open} onClose={onClose} title="Calculateur de gains">
      <p className="-mt-3 mb-6 text-[15px] text-slate-link">Le montant que vous recevez sur votre Mobile Money pour chaque vente, après la commission PayLinko de 10 %.</p>
      <label htmlFor="calc-price" className="label">Prix</label>
      <div className="flex rounded-ctl border border-line shadow-[0_1px_2px_rgba(0,0,0,0.04)] focus-within:border-ink focus-within:ring-1 focus-within:ring-ink">
        <input id="calc-price" inputMode="numeric" className="tabular min-h-[52px] w-full min-w-0 rounded-l-ctl bg-transparent px-4 text-[17px] focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0" value={price} onChange={(e) => setPrice(e.target.value)} />
        <span className="flex items-center px-4 text-muted">{currency}</span>
      </div>
      <p className="mt-2 text-sm text-slate-link">Le montant que l&apos;acheteur paiera</p>

      <p className="label mt-6">Commission PayLinko (10 %)</p>
      <div className="flex min-h-[52px] items-center justify-between rounded-ctl border border-line bg-surface px-4 text-[17px] text-muted">
        <span className="tabular">{r ? formatAmount(r.commission, exp) : "--"}</span>
        <span>{currency}</span>
      </div>

      <p className="label mt-6">Vous recevez</p>
      <div className="flex min-h-[52px] items-center justify-between rounded-ctl border border-line bg-surface px-4 text-[17px]" aria-live="polite">
        <span className="tabular font-semibold">{r ? formatAmount(r.net, exp) : "--"}</span>
        <span className="text-muted">{currency}</span>
      </div>
      <p className="mt-2 text-sm text-muted">Versé automatiquement dès que le paiement est confirmé.</p>

      <div className="mt-8 flex justify-end">
        <button type="button" className="btn-primary h-12" onClick={() => { onApply(price); onClose(); }}>
          Confirmer
        </button>
      </div>
    </Modal>
  );
}

export function ProductEditor() {
  const { id } = useParams();
  const editing = !!id;
  useDocumentTitle(editing ? "Modifier le lien" : "Créer un lien");
  const { user } = useAuth();
  const navigate = useNavigate();
  const { products } = useProducts();
  const product = editing ? products?.find((x) => x.id === id) ?? null : null;
  const currency = product?.currency ?? user?.currency ?? "XAF";
  const exp = exponentOf(currency);

  const [tab, setTab] = useState<"edit" | "preview">("edit");
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");
  const [cover, setCover] = useState<File | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [calc, setCalc] = useState(false);

  useEffect(() => {
    if (!product) return;
    setName(product.name);
    setPrice(toMajorInput(product.price, exp).replace(/\.0+$/, ""));
    setDescription(product.description);
  }, [product, exp]);

  if (editing && !products) return <PageLoader />;
  if (editing && !product) return <Alert>Ce lien n&apos;existe pas.</Alert>;

  const coverPreview = cover ? URL.createObjectURL(cover) : product?.cover_url ?? null;
  const minor = toMinor(price, exp);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (name.trim().length < 2) errs.name = "Donnez un nom à votre produit.";
    if (minor === null || minor <= 0 || minor % 10 ** exp !== 0) errs.price = "Indiquez un prix entier (sans centimes).";
    if (cover && cover.size > 5 * 1024 * 1024) errs.cover = "Image trop lourde (5 Mo max).";
    if (!editing && !file) errs.file = "Ajoutez le fichier que vos clients recevront.";
    setErrors(errs);
    if (Object.keys(errs).length) {
      setTab("edit");
      return;
    }
    const form = new FormData();
    form.append("name", name.trim());
    form.append("price", String(minor));
    form.append("description", description);
    if (cover) form.append("cover", cover);
    if (file) form.append("file", file);
    setBusy(true);
    setError("");
    try {
      const saved = editing ? await api<Product>(`/api/seller/products/${id}`, { method: "PATCH", form }) : await api<Product>("/api/seller/products", { form });
      navigate(`/vendeur/produits/${saved.id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const fieldErr = (k: string) => (errors[k] ? <p className="mt-1.5 text-xs font-medium text-bad-fg" role="alert">{errors[k]}</p> : null);

  return (
    <div className="max-w-[820px]">
      <PageHeader title={editing ? "Modifier le lien de paiement" : "Créer lien de paiement"} subtitle="Encaissez des paiements Mobile Money dans toute l'Afrique avec vos liens de paiement." />
      <div className="mb-6 inline-flex rounded-ctl bg-primary-soft p-1" role="tablist" aria-label="Mode">
        {(["edit", "preview"] as const).map((t) => (
          <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`min-h-[36px] rounded-md px-3.5 text-sm ${tab === t ? "bg-surface-card font-medium shadow-sm" : "text-slate-link"}`}>
            {t === "edit" ? "Éditer" : "Aperçu"}
          </button>
        ))}
      </div>

      {tab === "preview" ? (
        <div className="card overflow-hidden">
          {coverPreview ? <img src={coverPreview} alt="" className="aspect-[16/9] w-full object-cover" /> : <div className="flex aspect-[16/9] items-center justify-center bg-surface"><FileText className="h-12 w-12 text-muted" aria-hidden="true" /></div>}
          <div className="p-6">
            <p className="font-display text-2xl font-medium">{name || "Nom du produit"}</p>
            <p className="tabular mt-2 text-lg">{minor ? formatAmount(minor, exp) : "0"}<sup className="ml-0.5 text-xs">{currency}</sup></p>
            <p className="mt-3 whitespace-pre-line text-sm">{description || "La description de votre produit apparaîtra ici."}</p>
          </div>
        </div>
      ) : (
        <form id="product-form" onSubmit={submit} className="space-y-6" noValidate>
          <div>
            <p className="label">Image</p>
            <Dropzone id="cover" title="Glissez & déposez votre image ici" hint="Ou cliquez pour parcourir (JPG, PNG ou WebP, jusqu'à 5 Mo)" accept="image/jpeg,image/png,image/webp" file={cover} onFile={setCover} />
            {!cover && product?.cover_url && <img src={product.cover_url} alt="Image actuelle" className="mt-3 h-20 w-20 rounded-md object-cover" />}
            {fieldErr("cover")}
          </div>
          <div>
            <label htmlFor="p-name" className="label">Nom produit</label>
            <input id="p-name" className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Entrez le nom du produit" />
            {fieldErr("name")}
          </div>
          <div>
            <label htmlFor="p-price" className="label">Prix</label>
            <div className="flex rounded-ctl border border-line shadow-[0_1px_2px_rgba(0,0,0,0.04)] focus-within:border-ink focus-within:ring-1 focus-within:ring-ink">
              <input id="p-price" inputMode="numeric" className="tabular min-h-touch w-full min-w-0 rounded-l-ctl bg-transparent px-3.5 text-[15px] placeholder:text-muted/80 focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0" value={price} onChange={(e) => setPrice(e.target.value)} placeholder="0" />
              <span className="flex items-center px-3.5 text-sm text-muted">{currency}</span>
            </div>
            <p className="mt-1.5 text-xs text-ink/80">
              Utiliser cet{" "}
              <button type="button" className="underline underline-offset-2" onClick={() => setCalc(true)}>
                outil
              </button>{" "}
              pour calculer ce que vous recevez par vente.
            </p>
            {fieldErr("price")}
          </div>
          <div>
            <label htmlFor="p-desc" className="label">Description</label>
            <textarea id="p-desc" className="field min-h-[120px] py-3" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Décrivez votre produit en quelques mots." />
          </div>
          <div>
            <p className="label">Fichiers</p>
            <p className="-mt-1 mb-2 text-xs text-ink/80">Déposez le fichier que vous souhaitez partager à votre client après un achat.</p>
            <Dropzone id="file" title="Glissez & déposez votre fichier ici" hint="PDF, ZIP, EPUB, MP3, MP4, DOCX… jusqu'à 100 Mo" file={file} onFile={setFile} />
            {!file && product?.file_name && <p className="mt-2 text-xs text-muted">Fichier actuel : {product.file_name} ({formatSize(product.file_size)})</p>}
            {fieldErr("file")}
          </div>
        </form>
      )}

      {error && <div className="mt-6"><Alert>{error}</Alert></div>}
      <div className="mt-8 flex flex-wrap justify-end gap-2 border-t border-line pt-6">
        <Link to={editing ? `/vendeur/produits/${id}` : "/vendeur/produits"} className="btn-ghost rounded-full px-6">
          Annuler
        </Link>
        <button type={tab === "preview" ? "button" : "submit"} form="product-form" className="btn-primary" disabled={busy} onClick={tab === "preview" ? () => setTab("edit") : undefined}>
          {busy ? <Spinner /> : editing ? "Enregistrer" : "Créer le lien"}
        </button>
      </div>

      <Calculator open={calc} onClose={() => setCalc(false)} currency={currency} initial={price} onApply={setPrice} />
    </div>
  );
}
