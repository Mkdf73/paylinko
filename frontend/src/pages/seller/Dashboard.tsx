import { ArrowRight, CalendarDays, Check, ChevronsUpDown, Clock3, CreditCard, ShieldAlert } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Alert, PageHeader, PageLoader } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useDocumentTitle } from "@/lib/hooks";
import { formatAmount, formatCompact, formatDate, formatMoney } from "@/lib/money";
import type { SellerStats } from "@/lib/types";

const MONTHS = ["Jan", "Fév", "Mar", "Avr", "Mai", "Juin", "Juil", "Août", "Sep", "Oct", "Nov", "Déc"];
const DAYS = ["Dim", "Lun", "Mar", "Mer", "Jeu", "Ven", "Sam"];

/** Graduation « ronde » au-dessus du maximum (250K, 500K, 1000K…). */
function niceMax(v: number) {
  if (v <= 0) return 4;
  const p = 10 ** Math.floor(Math.log10(v));
  const m = [1, 2, 2.5, 4, 5, 10].find((x) => x * p >= v) ?? 10;
  return m * p;
}

function Bars({ points, label, exp }: { points: { key: string; label: string; amount: number }[]; label: string; exp: number }) {
  const max = niceMax(Math.max(...points.map((p) => p.amount)));
  const ticks = [1, 0.75, 0.5, 0.25, 0].map((t) => t * max);
  return (
    <figure aria-label={label}>
      <div className="grid h-[300px] grid-cols-[auto_minmax(0,1fr)] gap-3">
        <div className="flex flex-col justify-between pb-6 text-right text-xs text-muted" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} className="tabular leading-none">
              {formatCompact(t, exp)}
            </span>
          ))}
        </div>
        <div className="flex min-w-0 items-end gap-1.5 sm:gap-3">
          {points.map((p) => (
            <div key={p.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-2">
              <div className="flex w-full flex-1 items-end justify-center">
                <div
                  className="w-full max-w-[44px] rounded-t-[3px] bg-primary transition-[height] duration-500"
                  style={{ height: `${(p.amount / max) * 100}%`, minHeight: p.amount ? 3 : 0 }}
                  title={`${p.label} : ${formatAmount(p.amount, exp)}`}
                />
              </div>
              <span className="h-4 truncate text-xs text-muted">{p.label}</span>
            </div>
          ))}
        </div>
      </div>
      <figcaption className="sr-only">
        {points.map((p) => `${p.label} : ${formatAmount(p.amount, exp)}`).join(" ; ")}
      </figcaption>
    </figure>
  );
}

function Stat({ label, value, unit, icon }: { label: string; value: string; unit?: string; icon?: React.ReactNode }) {
  return (
    <div className="card min-w-0 p-5">
      <div className="flex items-start justify-between gap-2 text-sm">
        <span className="font-medium">{label}</span>
        {unit ? <span className="font-medium">{unit}</span> : icon}
      </div>
      <p className="tabular mt-3 truncate font-sans text-2xl font-bold">{value}</p>
    </div>
  );
}

export default function Dashboard() {
  useDocumentTitle("Tableau de bord");
  const { user } = useAuth();
  const [s, setS] = useState<SellerStats | null>(null);
  const [error, setError] = useState("");
  const [range, setRange] = useState<"year" | "week">("year");

  useEffect(() => {
    api<SellerStats>("/api/seller/stats").then(setS).catch((e: Error) => setError(e.message));
  }, []);

  if (error) return <Alert>{error}</Alert>;
  if (!s) return <PageLoader />;

  const exp = s.currency_exponent;
  const points =
    range === "year"
      ? s.last_12_months.map((p) => ({ key: p.date, label: MONTHS[Number(p.date.slice(5, 7)) - 1], amount: p.amount }))
      : s.last_7_days.map((p) => ({ key: p.date, label: DAYS[new Date(`${p.date}T12:00:00`).getDay()], amount: p.amount }));
  const first = s.last_12_months[0]?.date;
  const last = s.last_12_months[s.last_12_months.length - 1]?.date;

  return (
    <>
      <PageHeader
        title="Tableau de bord"
        subtitle="Une vue d'ensemble de votre activité sur PayLinko."
        actions={
          first && (
            <span className="inline-flex min-h-touch items-center gap-2 rounded-full border border-line px-4 text-sm font-medium">
              <CalendarDays className="h-4 w-4" aria-hidden="true" />
              {MONTHS[Number(first.slice(5, 7)) - 1]} {first.slice(0, 4)} – {MONTHS[Number(last!.slice(5, 7)) - 1]} {last!.slice(0, 4)}
            </span>
          )
        }
      />

      {s.pending_kyc_amount > 0 && user?.kyc_status !== "approved" && (
        <div className="mb-6 flex flex-col gap-3 rounded-card border border-wait-fg/20 bg-wait-bg p-4 sm:flex-row sm:items-center">
          <ShieldAlert className="h-5 w-5 shrink-0 text-wait-fg" aria-hidden="true" />
          <p className="min-w-0 flex-1 text-sm text-wait-fg">
            <strong className="tabular">{formatMoney(s.pending_kyc_amount, s.currency, exp)}</strong> vous attendent. Vérifiez votre identité pour recevoir vos versements : ils partiront automatiquement.
          </p>
          <Link to="/vendeur/profil" className="btn-primary h-10 min-h-0 shrink-0">
            Vérifier mon identité
          </Link>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat label="Total des revenus" unit={s.currency} value={formatAmount(s.total_earned, exp)} />
        <Stat label="Transactions réussies" value={String(s.sales_success)} icon={<CreditCard className="h-4 w-4" aria-hidden="true" />} />
        <Stat label="Transactions en attente" value={String(s.sales_pending)} icon={<Clock3 className="h-4 w-4" aria-hidden="true" />} />
        <Stat label="Reçu ce mois-ci" unit={s.currency} value={formatAmount(s.earned_month, exp)} />
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className="card p-5 sm:p-6" aria-labelledby="bilan">
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
            <h2 id="bilan" className="font-sans text-[15px] font-semibold">
              Bilan <span className="font-normal text-muted">({s.currency})</span>
            </h2>
            <div className="relative">
              <label htmlFor="range" className="sr-only">Période du graphique</label>
              <select id="range" className="field h-10 min-h-0 appearance-none pr-9 text-sm font-medium" value={range} onChange={(e) => setRange(e.target.value as "year" | "week")}>
                <option value="year">Dernière année</option>
                <option value="week">7 derniers jours</option>
              </select>
              <ChevronsUpDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
            </div>
          </div>
          <Bars points={points} exp={exp} label={`Revenus nets ${range === "year" ? "par mois sur 12 mois" : "par jour sur 7 jours"}`} />
        </section>

        <section className="card flex flex-col p-5 sm:p-6" aria-labelledby="recent">
          <div className="mb-4 flex items-center justify-between">
            <h2 id="recent" className="font-sans text-[15px] font-semibold">Dernières ventes</h2>
            <Link to="/vendeur/ventes" className="inline-flex min-h-touch items-center gap-1 text-sm font-medium text-slate-link hover:text-ink">
              Tout voir <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>
          {s.recent_sales.length === 0 ? (
            <p className="flex flex-1 items-center justify-center py-16 text-center font-medium">Aucune transaction réussie trouvée</p>
          ) : (
            <ul className="divide-y divide-line">
              {s.recent_sales.map((sale) => (
                <li key={sale.id} className="flex items-center gap-3 py-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-ok-bg text-ok-fg">
                    <Check className="h-4 w-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{sale.customer_name}</p>
                    <p className="truncate text-xs text-muted">
                      {sale.product_name} · {formatDate(sale.created_at)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="tabular whitespace-nowrap text-sm font-semibold">+{formatMoney(sale.net_amount ?? 0, sale.currency, exp)}</p>
                    <p className="tabular whitespace-nowrap text-xs text-muted">sur {formatMoney(sale.amount, sale.currency, exp)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {s.last_payout && (
            <p className="mt-auto border-t border-line pt-4 text-xs text-muted">
              Dernier versement : <span className="tabular font-medium text-ink">{formatMoney(s.last_payout.net_amount, s.last_payout.currency, exp)}</span> vers {s.last_payout.phone_masked} ·{" "}
              {formatDate(s.last_payout.created_at)}
            </p>
          )}
        </section>
      </div>
    </>
  );
}
