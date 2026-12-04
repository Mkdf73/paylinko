import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { DataTable, Pager, type Column } from "@/components/DataTable";
import { Alert, Logo, PageHeader, PageLoader, StatusBadge, TxStatus } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCountries, useDocumentTitle } from "@/lib/hooks";
import { exponentOf, formatDate, formatMoney } from "@/lib/money";
import type { PageOf, Payout, SellerStats } from "@/lib/types";

const KYC_LABEL: Record<string, string> = { approved: "Identité vérifiée", pending: "Vérification en cours", rejected: "Vérification refusée", none: "Identité non vérifiée" };

function maskPhone(msisdn: string | null) {
  if (!msisdn) return "—";
  const d = msisdn.replace(/\D/g, "");
  return `+${d.slice(0, 3)} ${d[3] ?? ""}XX XX XX ${d.slice(-2)}`;
}

export default function Payouts() {
  useDocumentTitle("Versements");
  const { user } = useAuth();
  const { countries } = useCountries();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<PageOf<Payout> | null>(null);
  const [stats, setStats] = useState<SellerStats | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<PageOf<Payout>>(`/api/seller/payouts?page=${page}&page_size=${pageSize}`).then(setData).catch((e: Error) => setError(e.message));
  }, [page, pageSize]);
  useEffect(() => {
    api<SellerStats>("/api/seller/stats").then(setStats).catch(() => undefined);
  }, []);

  if (!user) return null;
  const country = countries.find((c) => c.code === user.country);
  const operator = country?.operators.find((o) => o.code === user.payout_operator)?.name ?? user.payout_operator ?? "—";
  const exp = exponentOf(user.currency);
  const money = (p: Payout) => formatMoney(p.net_amount, p.currency, exponentOf(p.currency));

  const columns: Column<Payout>[] = [
    { key: "status", header: "Statut", cell: (p) => <TxStatus status={p.status} failedLabel="Échoué" /> },
    { key: "date", header: "Date", cell: (p) => <span className="tabular">{formatDate(p.completed_at ?? p.created_at)}</span> },
    { key: "product", header: "Vente", className: "hidden xl:table-cell", cell: (p) => <span className="block max-w-[200px] truncate">{p.product_name}</span> },
    { key: "gross", header: "Payé par le client", cell: (p) => <span className="tabular">{formatMoney(p.gross_amount, p.currency, exponentOf(p.currency))}</span> },
    { key: "fee", header: "Commission", cell: (p) => <span className="tabular text-muted">−{formatMoney(p.commission_amount, p.currency, exponentOf(p.currency))}</span> },
    { key: "net", header: "Versé", cell: (p) => <span className="tabular font-semibold">{money(p)}</span> },
    { key: "to", header: "Vers", className: "hidden min-[1400px]:table-cell", cell: (p) => <span className="tabular">{p.phone_masked}</span> },
  ];

  const Row = ({ k, v, tone }: { k: string; v: string; tone: "green" | "orange" }) => (
    <div className="flex items-baseline justify-between gap-4 py-1">
      <dt className={tone === "green" ? "text-brand-ink/80" : "text-white/75"}>{k}</dt>
      <dd className="tabular min-w-0 truncate text-right font-medium">{v}</dd>
    </div>
  );

  return (
    <>
      <PageHeader title="Versements" subtitle="Recevez 90 % de chaque vente directement sur votre portefeuille Mobile Money, sans demande de retrait." />
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}

      <div className="grid max-w-[1000px] gap-5 lg:grid-cols-2">
        <section className="rounded-2xl bg-brand-soft p-6 text-brand-ink" aria-label="Compte de réception">
          <div className="mb-5 flex items-center justify-between">
            <Logo />
            <span className="text-sm font-semibold">{user.currency}</span>
          </div>
          <dl className="text-[15px] text-ink">
            <Row tone="green" k="Titulaire" v={user.full_name} />
            <Row tone="green" k="Email" v={user.email} />
            <Row tone="green" k="Pays" v={country?.name ?? user.country} />
            <Row tone="green" k="Opérateur" v={operator} />
            <Row tone="green" k="Numéro" v={maskPhone(user.payout_phone)} />
            <div className="flex items-baseline justify-between gap-4 py-1">
              <dt className="text-brand-ink/80">Statut</dt>
              <dd><StatusBadge status={user.kyc_status} label={KYC_LABEL[user.kyc_status]} /></dd>
            </div>
          </dl>
        </section>

        <section className="rounded-2xl bg-accent p-6 text-white" aria-label="Totaux">
          <div className="mb-5 flex items-center justify-between">
            <Logo light className="[&_rect:first-child]:stroke-white [&_rect:last-child]:stroke-[#FFD9C9]" />
            <span className="text-sm font-semibold text-[#FFE3D6]">TOTAUX</span>
          </div>
          {stats ? (
            <dl className="text-[15px]">
              <Row tone="orange" k="Total reçu" v={formatMoney(stats.total_earned, stats.currency, exp)} />
              <Row tone="orange" k="Reçu ce mois-ci" v={formatMoney(stats.earned_month, stats.currency, exp)} />
              <Row tone="orange" k="Reçu aujourd'hui" v={formatMoney(stats.earned_today, stats.currency, exp)} />
              <Row tone="orange" k="En attente (KYC)" v={formatMoney(stats.pending_kyc_amount, stats.currency, exp)} />
              <Row tone="orange" k="Ventes réussies" v={String(stats.sales_success)} />
              <Row tone="orange" k="Commission PayLinko" v="10 %" />
            </dl>
          ) : (
            <PageLoader />
          )}
        </section>
      </div>
      <p className="mt-4 max-w-[1000px] text-xs text-muted">
        Chaque paiement confirmé déclenche immédiatement le versement de votre part. Pour changer de numéro de réception, allez dans votre{" "}
        <Link to="/vendeur/profil" className="underline underline-offset-2">profil</Link>.
        {user.kyc_status !== "approved" && " Vos versements partiront automatiquement dès que votre identité sera vérifiée."}
      </p>

      <h2 className="mb-4 mt-10 font-sans text-base font-semibold">Historique des versements</h2>
      {!data ? (
        <PageLoader />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data.items}
            empty="Aucun versement pour l'instant : ils apparaîtront ici après votre première vente."
            mobile={(p) => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{p.product_name}</p>
                  <p className="tabular mt-0.5 text-xs text-muted">{formatDate(p.completed_at ?? p.created_at)} · {p.phone_masked}</p>
                  <div className="mt-1.5"><TxStatus status={p.status} failedLabel="Échoué" /></div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="tabular font-semibold">{money(p)}</p>
                  <p className="tabular text-xs text-muted">sur {formatMoney(p.gross_amount, p.currency, exponentOf(p.currency))}</p>
                </div>
              </div>
            )}
          />
          <Pager page={page} pageSize={pageSize} total={data.total} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
        </>
      )}
    </>
  );
}
