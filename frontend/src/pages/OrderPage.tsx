import { CheckCircle2, Download, Lock, RefreshCw, Smartphone, XCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Alert, Logo, PageLoader, Spinner } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";
import { formatDate, formatMoney } from "@/lib/money";
import type { OrderStatusInfo } from "@/lib/types";
import NotFound from "./NotFound";

const POLL_MS = 3000;

export default function OrderPage() {
  const { id = "" } = useParams();
  const [order, setOrder] = useState<OrderStatusInfo | null>(null);
  const [missing, setMissing] = useState(false);
  const [error, setError] = useState("");
  const [renewing, setRenewing] = useState(false);
  useDocumentTitle(order?.status === "success" ? "Paiement confirmé" : order?.status === "failed" ? "Paiement échoué" : "Confirmation du paiement");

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
    <div className="min-h-screen bg-surface">
      <header className="border-b border-line bg-surface-card">
        <div className="mx-auto flex h-14 max-w-xl items-center justify-between px-4">
          <Link to="/" aria-label="PayLinko, accueil">
            <Logo />
          </Link>
          <span className="flex items-center gap-1.5 text-xs text-muted">
            <Lock className="h-3.5 w-3.5" aria-hidden="true" /> Paiement sécurisé
          </span>
        </div>
      </header>

      <main className="mx-auto max-w-xl px-4 py-8">
        {!order ? (
          error ? <Alert>{error}</Alert> : <PageLoader />
        ) : (
          <>
            <section className="card p-6 text-center" aria-live="polite">
              {order.status === "pending" && (
                <>
                  <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-wait-bg text-wait-fg">
                    <Smartphone className="h-8 w-8" aria-hidden="true" />
                  </span>
                  <h1 className="mt-4 text-2xl font-bold">Confirmez sur votre téléphone</h1>
                  <p className="mt-2 text-muted">
                    Une demande de paiement de <strong className="tabular text-ink">{formatMoney(order.amount, order.currency, order.currency_exponent)}</strong> a été envoyée au{" "}
                    <span className="tabular">{order.phone_masked}</span>. Validez-la avec votre code secret.
                  </p>
                  <p className="mt-5 flex items-center justify-center gap-2 text-sm text-muted">
                    <Spinner className="h-4 w-4" /> En attente de la confirmation de l&apos;opérateur…
                  </p>
                </>
              )}
              {order.status === "success" && (
                <>
                  <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ok-bg text-ok-fg">
                    <CheckCircle2 className="h-8 w-8" aria-hidden="true" />
                  </span>
                  <h1 className="mt-4 text-2xl font-bold">Paiement confirmé</h1>
                  <p className="mt-2 text-muted">Merci {order.customer_name.split(" ")[0]} ! Votre fichier est prêt. Un lien vous a aussi été envoyé à {order.customer_email}.</p>
                  {order.download_url ? (
                    <>
                      <a href={order.download_url} className="btn-primary mt-6 h-12 w-full text-base" download>
                        <Download className="h-5 w-5" aria-hidden="true" /> Télécharger {order.file_name ?? "le fichier"}
                      </a>
                      {order.download_expires_at && <p className="mt-2 text-xs text-muted">Lien personnel valable jusqu&apos;au {formatDate(order.download_expires_at, true)}.</p>}
                    </>
                  ) : (
                    <>
                      <p className="mt-6 text-sm text-muted">Votre lien de téléchargement a expiré.</p>
                      <button type="button" className="btn-primary mt-3 h-12 w-full" onClick={renew} disabled={renewing}>
                        {renewing ? <Spinner /> : <><RefreshCw className="h-4 w-4" aria-hidden="true" /> Obtenir un nouveau lien</>}
                      </button>
                    </>
                  )}
                </>
              )}
              {order.status === "failed" && (
                <>
                  <span className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-bad-bg text-bad-fg">
                    <XCircle className="h-8 w-8" aria-hidden="true" />
                  </span>
                  <h1 className="mt-4 text-2xl font-bold">Paiement non abouti</h1>
                  <p className="mt-2 text-muted">{order.failure_reason ?? "Le paiement a été refusé ou annulé."} Aucun montant n&apos;a été débité.</p>
                  <button type="button" className="btn-primary mt-6 h-12 w-full" onClick={() => window.history.back()}>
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

            <section className="card mt-4 p-6" aria-labelledby="recu">
              <h2 id="recu" className="text-base font-bold">
                Reçu
              </h2>
              <dl className="mt-3 divide-y divide-line text-sm">
                {[
                  ["Produit", order.product_name],
                  ["Vendeur", order.seller_name],
                  ["Montant", formatMoney(order.amount, order.currency, order.currency_exponent)],
                  ["Payé avec", `${order.operator.replace(/_/g, " ")} · ${order.phone_masked}`],
                  ["Date", formatDate(order.paid_at ?? order.created_at, true)],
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
