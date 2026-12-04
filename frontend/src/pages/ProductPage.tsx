import { FileText, Lock, ShieldCheck, Smartphone } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Alert, Field, Logo, PageLoader, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useCountries, useDocumentTitle } from "@/lib/hooks";
import { formatMoney, formatSize } from "@/lib/money";
import type { PublicProduct } from "@/lib/types";
import NotFound from "./NotFound";

export default function ProductPage() {
  const { slug = "" } = useParams();
  const navigate = useNavigate();
  const [product, setProduct] = useState<PublicProduct | null>(null);
  const [missing, setMissing] = useState(false);
  const { countries } = useCountries();
  useDocumentTitle(product?.name ?? "");

  const [f, setF] = useState({ customer_name: "", customer_email: "", country: "", operator: "", phone: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<PublicProduct>(`/api/public/products/${encodeURIComponent(slug)}`, { auth: false })
      .then(setProduct)
      .catch((e: ApiError) => (e.status === 404 ? setMissing(true) : setError(e.message)));
  }, [slug]);

  // Seuls les pays dont la devise est celle du produit peuvent payer (pas de conversion).
  const payable = useMemo(() => countries.filter((c) => c.currency === product?.currency && c.operators.some((o) => o.deposits)), [countries, product]);
  const country = payable.find((c) => c.code === f.country);
  useEffect(() => {
    if (payable.length === 1 && !f.country) setF((p) => ({ ...p, country: payable[0].code }));
  }, [payable, f.country]);

  if (missing) return <NotFound />;
  if (!product) return error ? <div className="p-6"><Alert>{error}</Alert></div> : <PageLoader />;

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value, ...(k === "country" ? { operator: "" } : {}) }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (f.customer_name.trim().length < 2) errs.customer_name = "Indiquez votre nom.";
    if (!/^\S+@\S+\.\S+$/.test(f.customer_email)) errs.customer_email = "Adresse email invalide. Le fichier vous sera envoyé à cette adresse.";
    if (!f.country) errs.country = "Choisissez votre pays.";
    if (!f.operator) errs.operator = "Choisissez votre opérateur.";
    if (f.phone.replace(/\D/g, "").length < 6) errs.phone = "Numéro trop court.";
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError("");
    try {
      const r = await api<{ order_id: string }>("/api/payments", { body: { slug, ...f }, auth: false });
      navigate(`/commande/${r.order_id}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  const price = formatMoney(product.price, product.currency, product.currency_exponent);

  return (
    <div className="min-h-screen bg-surface">
      <header className="border-b border-line bg-surface-card">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Link to="/" aria-label="PayLinko">
            <Logo />
          </Link>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Paiement sécurisé
          </span>
        </div>
      </header>

      <main className="mx-auto grid max-w-5xl gap-6 px-4 py-6 md:grid-cols-[1fr_400px] md:gap-10 md:py-10">
        <section>
          <div className="overflow-hidden rounded-card bg-ink">
            {product.cover_url ? (
              <img src={product.cover_url} alt={`Couverture : ${product.name}`} className="aspect-[4/3] w-full object-cover" />
            ) : (
              <div className="flex aspect-[4/3] items-center justify-center bg-gradient-to-br from-primary to-ink">
                <FileText className="h-16 w-16 text-acid" aria-hidden="true" />
              </div>
            )}
          </div>
          <p className="mt-5 text-sm text-muted">Vendu par {product.seller_name}</p>
          <h1 className="mt-1 text-2xl font-bold sm:text-3xl">{product.name}</h1>
          <p className="tabular mt-2 font-display text-3xl font-bold text-primary">{price}</p>
          {product.description && <p className="mt-4 whitespace-pre-line leading-relaxed text-ink/85">{product.description}</p>}
          {product.file_name && (
            <div className="card mt-5 flex items-center gap-3 p-4">
              <FileText className="h-6 w-6 shrink-0 text-primary" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-sm font-semibold">Vous recevez</p>
                <p className="truncate text-sm text-muted">
                  {product.file_name} {product.file_size ? `· ${formatSize(product.file_size)}` : ""}
                </p>
              </div>
            </div>
          )}
        </section>

        <section aria-labelledby="pay-title" className="card h-fit p-5 sm:p-6 md:sticky md:top-6">
          <h2 id="pay-title" className="text-lg font-bold">
            Payer avec Mobile Money
          </h2>
          <p className="mb-5 mt-1 text-sm text-muted">Vous confirmerez le paiement sur votre téléphone.</p>

          {!product.available ? (
            <Alert tone="wait">Ce produit n&apos;est pas disponible à la vente pour le moment.</Alert>
          ) : (
            <form onSubmit={submit} className="space-y-4" noValidate>
              <Field label="Nom complet" error={errors.customer_name}>
                {(id) => <input id={id} className="field" autoComplete="name" value={f.customer_name} onChange={set("customer_name")} />}
              </Field>
              <Field label="Email" error={errors.customer_email} hint="Le lien de téléchargement vous sera envoyé ici.">
                {(id) => <input id={id} type="email" inputMode="email" className="field" autoComplete="email" value={f.customer_email} onChange={set("customer_email")} />}
              </Field>
              <Field label="Pays" error={errors.country}>
                {(id) => (
                  <select id={id} className="field" value={f.country} onChange={set("country")}>
                    <option value="">Choisir votre pays</option>
                    {payable.map((c) => (
                      <option key={c.code} value={c.code}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Opérateur" error={errors.operator}>
                {(id) => (
                  <select id={id} className="field" value={f.operator} onChange={set("operator")} disabled={!country}>
                    <option value="">{country ? "Choisir votre opérateur" : "Choisissez d'abord un pays"}</option>
                    {country?.operators.filter((o) => o.deposits).map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Numéro Mobile Money" error={errors.phone}>
                {(id) => (
                  <div className="flex gap-2">
                    <span className="flex min-h-touch items-center rounded-ctl border border-line bg-surface px-3 text-sm text-muted">+{country?.prefix ?? "…"}</span>
                    <input id={id} type="tel" inputMode="tel" className="field" autoComplete="tel-national" value={f.phone} onChange={set("phone")} />
                  </div>
                )}
              </Field>
              {error && <Alert>{error}</Alert>}
              <button type="submit" className="btn-primary h-12 w-full text-base" disabled={busy}>
                {busy ? <Spinner /> : <>Payer {price}</>}
              </button>
              <ul className="space-y-1.5 text-xs text-muted">
                <li className="flex items-center gap-1.5">
                  <Smartphone className="h-3.5 w-3.5" aria-hidden="true" /> Une demande de confirmation s&apos;affichera sur votre téléphone.
                </li>
                <li className="flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Aucun compte à créer, aucune carte bancaire.
                </li>
              </ul>
            </form>
          )}
        </section>
      </main>
    </div>
  );
}
