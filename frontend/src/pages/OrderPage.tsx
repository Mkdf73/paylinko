import { Check, Download, ExternalLink, RefreshCw, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Alert, Logo, PageLoader, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";
import { formatDate, formatMoney } from "@/lib/money";
import type { OrderStatusInfo } from "@/lib/types";
import NotFound from "./NotFound";

const POLL_MS = 3000;
const WINDOW_S = 5 * 60; // compte à rebours affiché pendant la confirmation sur le téléphone

/** Anneau du compte à rebours (« 04:57 »). */
function Countdown({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);
  const left = Math.max(0, WINDOW_S - Math.floor((now - Date.parse(since)) / 1000));
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  const r = 92;
  const c = 2 * Math.PI * r;
  return (
    <div className="relative mx-auto h-52 w-52">
      <svg viewBox="0 0 208 208" className="h-full w-full -rotate-90" aria-hidden="true">
        <circle cx="104" cy="104" r={r} fill="none" stroke="#E4E4E7" strokeWidth="10" />
        <circle cx="104" cy="104" r={r} fill="none" stroke="currentColor" className="text-primary transition-[stroke-dashoffset] duration-1000 ease-linear" strokeWidth="10" strokeDasharray={c} strokeDashoffset={c * (1 - left / WINDOW_S)} />
      </svg>
      <span className="tabular absolute inset-0 flex items-center justify-center text-4xl font-bold" role="timer" aria-label={`Temps restant ${mm} minutes ${ss} secondes`}>
        {mm}:{ss}
      </span>
    </div>
  );
}

export default function OrderPage() {
  const { id = "" } = useParams();
  const [order, setOrder] = useState<OrderStatusInfo | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [renewing, setRenewing] = useState(false);
  useDocumentTitle(order?.status === "success" ? "Paiement confirmé" : order?.status === "failed" ? "Paiement échoué" : "En attente");

  const load = useCallback(
    () =>
      api<OrderStatusInfo>(`/api/orders/${encodeURIComponent(id)}/status`, { auth: false })
        .then((o) => {
          setOrder(o);
          setError("");
        })
        .catch((e: ApiError) => (e.status === 404 || e.status === 422 ? setMissing(true) : setError(e.message))),
    [id],
  );

  // Le statut vient toujours du serveur (lui-même confirmé par l'agrégateur) : on interroge toutes les 3 s.
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (order && order.status !== "pending") return;
    const t = window.setInterval(load, POLL_MS);
    return () => window.clearInterval(t);
  }, [order, load]);

  const renew = async () => {
    setRenewing(true);
    try {
      setOrder(await api<OrderStatusInfo>(`/api/orders/${encodeURIComponent(id)}/download-link`, { method: "POST", auth: false }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setRenewing(false);
    }
  };

  if (missing) return <NotFound />;

  return (
    <div className="min-h-screen bg-surface-card">
      <header className="flex justify-center pt-6">
        <Link to="/" aria-label="PayLinko, accueil">
          <Logo />
        </Link>
      </header>

      <main className="mx-auto max-w-xl px-4 pb-12 pt-12 sm:pt-20">
        {!order ? (
          error ? <Alert>{error}</Alert> : <PageLoader />
        ) : (
          <>
            <section className="text-center" aria-live="polite">
              {order.status === "pending" && (
                <>
                  <Countdown since={order.created_at} />
                  <h1 className="mt-10 font-sans text-lg font-bold">En attente</h1>
                  {order.authorization_url ? (
                    <>
                      <p className="mx-auto mt-3 max-w-md text-[15px] text-muted">
                        Confirmez le paiement sur la page de votre opérateur. Sur ordinateur, scannez le QR code avec l&apos;application installée sur votre téléphone.
                      </p>
                      <a href={order.authorization_url} rel="noopener noreferrer" className="btn-primary mt-6 h-12 px-6 text-[15px]">
                        Confirmer le paiement <ExternalLink className="h-4 w-4" aria-hidden="true" />
                      </a>
                    </>
                  ) : (
                    <p className="mx-auto mt-3 max-w-md text-[15px] text-muted">
                      Vous allez recevoir une requête de paiement de la part de votre opérateur au <span className="tabular whitespace-nowrap">{order.phone_masked}</span>. Veuillez
                      compléter cette étape pour finaliser votre achat.
                    </p>
                  )}
                  <p className="mt-6 inline-flex items-center gap-2 text-sm text-muted">
                    <Spinner className="h-4 w-4" /> Vérification auprès de l&apos;opérateur…
                  </p>
                </>
              )}
              {order.status === "success" && (
                <>
                  <span className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border-[6px] border-brand text-brand">
                    <Check className="h-11 w-11" strokeWidth={3} aria-hidden="true" />
                  </span>
                  <h1 className="mt-8 font-sans text-lg font-bold">Paiement confirmé</h1>
                  <p className="mx-auto mt-3 max-w-md text-[15px] text-muted">
                    Merci {order.customer_name.split(" ")[0]} ! Votre fichier est prêt. Un lien vous a aussi été envoyé à {order.customer_email}.
                  </p>
                  {order.download_url ? (
                    <>
                      <a href={order.download_url} className="btn-primary mx-auto mt-8 h-12 w-full max-w-sm text-[15px]" download>
                        <Download className="h-5 w-5" aria-hidden="true" /> Télécharger {order.file_name ?? "le fichier"}
                      </a>
                      {order.download_expires_at && <p className="mt-3 text-xs text-muted">Lien personnel valable jusqu&apos;au {formatDate(order.download_expires_at)}.</p>}
                    </>
                  ) : (
                    <>
                      <p className="mt-8 text-sm text-muted">Votre lien de téléchargement a expiré.</p>
                      <button type="button" className="btn-primary mx-auto mt-3 h-12 w-full max-w-sm" onClick={renew} disabled={renewing}>
                        {renewing ? <Spinner /> : <><RefreshCw className="h-4 w-4" aria-hidden="true" /> Obtenir un nouveau lien</>}
                      </button>
                    </>
                  )}
                </>
              )}
              {order.status === "failed" && (
                <>
                  <span className="mx-auto flex h-24 w-24 items-center justify-center rounded-full border-[6px] border-bad-fg text-bad-fg">
                    <X className="h-11 w-11" strokeWidth={3} aria-hidden="true" />
                  </span>
                  <h1 className="mt-8 font-sans text-lg font-bold">Paiement non abouti</h1>
                  <p className="mx-auto mt-3 max-w-md text-[15px] text-muted">{order.failure_reason ?? "Le paiement a été refusé ou annulé."} Aucun montant n&apos;a été débité.</p>
                  <button type="button" className="btn-primary mx-auto mt-8 h-12 w-full max-w-sm" onClick={() => window.history.back()}>
                    Réessayer
                  </button>
                </>
              )}
              {error && (
                <div className="mt-4 text-left">
                  <Alert>{error}</Alert>
                </div>
              )}
            </section>

            <section className="card mt-12 p-6" aria-labelledby="recu">
              <h2 id="recu" className="font-display text-base font-semibold">
                Reçu
              </h2>
              <dl className="mt-3 divide-y divide-line text-sm">
                {[
                  ["Produit", order.product_name],
                  ["Vendeur", order.seller_name],
                  ["Montant", formatMoney(order.amount, order.currency, order.currency_exponent)],
                  ["Payé avec", `${order.operator.replace(/_/g, " ")} · ${order.phone_masked}`],
                  ["Date", formatDate(order.paid_at ?? order.created_at)],
                  ["Référence", order.order_id.slice(0, 8).toUpperCase()],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between gap-4 py-2.5">
                    <dt className="text-muted">{k}</dt>
                    <dd className="tabular min-w-0 truncate text-right font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
            <p className="mt-6 text-center text-xs text-muted">Gardez cette page : elle vous permet de retélécharger votre fichier.</p>
          </>
        )}
      </main>
    </div>
  );
}
