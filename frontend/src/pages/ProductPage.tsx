import { ChevronDown, FileText, Lock } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Alert, Logo, PageLoader, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useCountries, useDocumentTitle } from "@/lib/hooks";
import { formatAmount, formatMoney, formatSize } from "@/lib/money";
import type { PublicProduct } from "@/lib/types";
import NotFound from "./NotFound";

/** Page produit publique (mobile d'abord) : visuel et description à gauche, carte « Paiement » à droite. */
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
    if (f.customer_name.trim().length < 2) errs.customer_name = "Indiquez votre nom et prénom.";
    if (!/^\S+@\S+\.\S+$/.test(f.customer_email)) errs.customer_email = "Adresse email invalide. Le fichier vous sera envoyé à cette adresse.";
    if (!f.country) errs.phone = "Choisissez l'indicatif de votre pays.";
    else if (f.phone.replace(/\D/g, "").length < 6) errs.phone = "Numéro trop court.";
    if (!f.operator) errs.operator = "Choisissez votre opérateur.";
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

  const err = (k: string) =>
    errors[k] ? (
      <p className="mt-1.5 text-xs font-medium text-bad-fg" role="alert">
        {errors[k]}
      </p>
    ) : null;

  return (
    <div className="min-h-screen bg-surface-card">
      <main className="mx-auto max-w-[1100px] px-4 pb-12 pt-6 sm:px-6 md:pt-12">
        <Link to="/" aria-label="PayLinko, accueil" className="inline-block">
          <Logo />
        </Link>

        <div className="mt-6 grid gap-8 md:grid-cols-[minmax(0,1fr)_340px] md:gap-8">
          <section className="min-w-0">
            <div className="overflow-hidden rounded-card bg-surface">
              {product.cover_url ? (
                <img src={product.cover_url} alt={`Visuel : ${product.name}`} className="aspect-[16/10] w-full object-cover" />
              ) : (
                <div className="flex aspect-[16/10] items-center justify-center">
                  <FileText className="h-16 w-16 text-muted" aria-hidden="true" />
                </div>
              )}
            </div>
            <h1 className="mt-8 font-display text-[28px] font-medium leading-tight tracking-tight sm:text-[32px]">{product.name}</h1>
            <p className="tabular mt-3 text-xl font-medium">
              {formatAmount(product.price, product.currency_exponent)}
              <sup className="ml-0.5 text-xs font-medium">{product.currency}</sup>
            </p>
            {product.description && <p className="mt-4 whitespace-pre-line leading-relaxed">{product.description}</p>}
            {product.file_name && (
              <p className="mt-5 flex items-center gap-2 text-sm text-muted">
                <FileText className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="truncate">
                  Vous recevez : {product.file_name}
                  {product.file_size ? ` · ${formatSize(product.file_size)}` : ""}
                </span>
              </p>
            )}
            <p className="mt-2 text-sm text-muted">Vendu par {product.seller_name}</p>
          </section>

          <section aria-labelledby="pay-title" className="card h-fit p-6 md:sticky md:top-6">
            <h2 id="pay-title" className="font-display text-lg font-semibold">
              Paiement
            </h2>
            <p className="mb-6 mt-1 text-sm text-slate-link">Pour procéder à l&apos;achat, veuillez compléter les informations demandées.</p>

            {!product.available ? (
              <Alert tone="wait">Ce produit n&apos;est pas disponible à la vente pour le moment.</Alert>
            ) : (
              <form onSubmit={submit} className="space-y-4" noValidate>
                <div>
                  <label htmlFor="pay-name" className="label">
                    Nom et prénom
                  </label>
                  <input id="pay-name" className="field" autoComplete="name" placeholder="Jean Kamga" value={f.customer_name} onChange={set("customer_name")} />
                  {err("customer_name")}
                </div>
                <div>
                  <label htmlFor="pay-email" className="label">
                    Email
                  </label>
                  <input id="pay-email" type="email" inputMode="email" className="field" autoComplete="email" placeholder="jean@exemple.com" value={f.customer_email} onChange={set("customer_email")} />
                  {err("customer_email")}
                </div>
                <div>
                  <label htmlFor="pay-phone" className="label">
                    Numéro mobile money
                  </label>
                  <div className="flex rounded-ctl border border-line shadow-[0_1px_2px_rgba(0,0,0,0.04)] focus-within:border-ink focus-within:ring-1 focus-within:ring-ink">
                    <div className="relative shrink-0 border-r border-line">
                      <select
                        aria-label="Pays"
                        className="h-full min-h-touch w-[84px] appearance-none rounded-l-ctl bg-transparent pl-3 pr-7 text-[15px] focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
                        value={f.country}
                        onChange={set("country")}
                      >
                        <option value="">--</option>
                        {payable.map((c) => (
                          <option key={c.code} value={c.code}>
                            +{c.prefix} {c.name}
                          </option>
                        ))}
                      </select>
                      <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                    </div>
                    <input
                      id="pay-phone"
                      type="tel"
                      inputMode="tel"
                      className="min-h-touch w-full min-w-0 rounded-r-ctl bg-transparent px-3 text-[15px] placeholder:text-muted/80 focus:outline-none focus-visible:ring-0 focus-visible:ring-offset-0"
                      autoComplete="tel-national"
                      placeholder="XXX XXX XXX"
                      value={f.phone}
                      onChange={set("phone")}
                    />
                  </div>
                  {country && <p className="mt-1.5 text-xs text-muted">{country.name} · indicatif +{country.prefix}</p>}
                  {err("phone")}
                </div>
                <div>
                  <label htmlFor="pay-op" className="label">
                    Opérateur
                  </label>
                  <select id="pay-op" className="field" value={f.operator} onChange={set("operator")} disabled={!country}>
                    <option value="">Choisir opérateur</option>
                    {country?.operators.filter((o) => o.deposits).map((o) => (
                      <option key={o.code} value={o.code}>
                        {o.name}
                      </option>
                    ))}
                  </select>
                  {err("operator")}
                </div>
                <p className="tabular pt-1 text-center text-lg font-medium">{formatMoney(product.price, product.currency, product.currency_exponent)}</p>
                {error && <Alert>{error}</Alert>}
                <button type="submit" className="btn-primary h-12 w-full text-[15px]" disabled={busy}>
                  {busy ? <Spinner /> : "Payer"}
                </button>
                <p className="flex items-center justify-center gap-1.5 text-xs text-muted">
                  <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Paiement sécurisé par Mobile Money
                </p>
              </form>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
