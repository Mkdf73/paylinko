import { CirclePlus, Download, MoreHorizontal, SlidersHorizontal } from "lucide-react";
import { useEffect, useState } from "react";
import { DataTable, Pager, type Column } from "@/components/DataTable";
import { Alert, Modal, PageHeader, PageLoader, Spinner, TxStatus } from "@/components/ui";
import { api, downloadAuthed } from "@/lib/api";
import { useDocumentTitle } from "@/lib/hooks";
import { exponentOf, formatDate, formatMoney } from "@/lib/money";
import type { PageOf, Sale } from "@/lib/types";

const STATUSES = [
  { v: "", l: "Tous" },
  { v: "success", l: "Succès" },
  { v: "pending", l: "En attente" },
  { v: "failed", l: "Non collecté" },
];
const PERIODS = [
  { v: "all", l: "Toute la période" },
  { v: "today", l: "Aujourd'hui" },
  { v: "7d", l: "7 derniers jours" },
  { v: "30d", l: "30 derniers jours" },
  { v: "90d", l: "90 derniers jours" },
];

/** Petit menu déroulant en pilule (« ⊕ Status », « Filtres »). */
function PillSelect({ id, label, icon, value, options, onChange }: { id: string; label: string; icon: React.ReactNode; value: string; options: { v: string; l: string }[]; onChange: (v: string) => void }) {
  const current = options.find((o) => o.v === value);
  return (
    <div className="relative">
      <span className="btn-ghost pointer-events-none h-10 min-h-0 rounded-full px-4">
        {icon}
        {value && current && current.v !== "all" ? current.l : label}
      </span>
      <select id={id} aria-label={label} className="absolute inset-0 cursor-pointer opacity-0" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.v} value={o.v}>{o.l}</option>
        ))}
      </select>
    </div>
  );
}

export default function Sales() {
  useDocumentTitle("Transactions");
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [period, setPeriod] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<PageOf<Sale> | null>(null);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);
  const [detail, setDetail] = useState<Sale | null>(null);

  // Recherche avec un léger délai pour ne pas interroger l'API à chaque touche.
  useEffect(() => {
    const t = window.setTimeout(() => {
      setQuery(q);
      setPage(1);
    }, 300);
    return () => window.clearTimeout(t);
  }, [q]);

  const params = new URLSearchParams({ period, ...(status ? { status } : {}), ...(query.trim() ? { q: query.trim() } : {}) });
  const qs = params.toString();
  useEffect(() => {
    api<PageOf<Sale>>(`/api/seller/sales?${qs}&page=${page}&page_size=${pageSize}`)
      .then(setData)
      .catch((e: Error) => setError(e.message));
  }, [qs, page, pageSize]);

  const exportCsv = async () => {
    setExporting(true);
    try {
      await downloadAuthed(`/api/seller/sales/export?${qs}`, "ventes-paylinko.csv");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const money = (s: Sale) => formatMoney(s.amount, s.currency, exponentOf(s.currency));
  const columns: Column<Sale>[] = [
    { key: "id", header: "ID", cell: (s) => <span className="tabular">{s.id.slice(0, 8)}…</span> },
    { key: "status", header: "Statut", cell: (s) => <TxStatus status={s.status} /> },
    { key: "date", header: "Date", cell: (s) => <span className="tabular">{formatDate(s.created_at)}</span> },
    { key: "product", header: "Produit", className: "hidden min-[1400px]:table-cell", cell: (s) => <span className="block max-w-[180px] truncate">{s.product_name}</span> },
    { key: "name", header: "Nom client", cell: (s) => <span className="block max-w-[160px] truncate">{s.customer_name}</span> },
    { key: "phone", header: "Numéro client", cell: (s) => <span className="tabular">{s.phone_masked}</span> },
    { key: "amount", header: "Montant", cell: (s) => <span className="tabular">{money(s)}</span> },
    {
      key: "more",
      header: "",
      className: "w-12 text-right",
      cell: (s) => (
        <button type="button" onClick={() => setDetail(s)} className="inline-flex h-9 w-9 items-center justify-center rounded-full hover:bg-black/[0.05]" aria-label={`Détail de la transaction ${s.id.slice(0, 8)}`}>
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      ),
    },
  ];

  return (
    <>
      <PageHeader title="Transactions" subtitle="Suivez, filtrez et exportez les ventes qui comptent pour votre business." />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <label htmlFor="tx-search" className="sr-only">Filtrer les transactions</label>
        <input id="tx-search" type="search" className="field h-10 min-h-0 w-full text-sm sm:w-64" placeholder="Filtrer transactions..." value={q} onChange={(e) => setQ(e.target.value)} />
        <PillSelect id="tx-status" label="Statut" icon={<CirclePlus className="h-4 w-4" aria-hidden="true" />} value={status} options={STATUSES} onChange={(v) => { setStatus(v); setPage(1); }} />
        <div className="flex gap-2 sm:ml-auto">
          <PillSelect id="tx-period" label="Filtres" icon={<SlidersHorizontal className="h-4 w-4" aria-hidden="true" />} value={period} options={PERIODS} onChange={(v) => { setPeriod(v); setPage(1); }} />
          <button type="button" className="btn-ghost h-10 min-h-0 rounded-full px-4" onClick={exportCsv} disabled={exporting}>
            {exporting ? <Spinner className="h-4 w-4" /> : <Download className="h-4 w-4" aria-hidden="true" />} Télécharger
          </button>
        </div>
      </div>

      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!data ? (
        <PageLoader />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data.items}
            empty={query || status || period !== "all" ? "Aucune transaction ne correspond à ces filtres" : "Aucune transaction pour l'instant"}
            mobile={(s) => (
              <button type="button" className="flex w-full items-start justify-between gap-3 text-left" onClick={() => setDetail(s)}>
                <div className="min-w-0">
                  <p className="truncate font-medium">{s.customer_name}</p>
                  <p className="truncate text-xs text-muted">{s.product_name}</p>
                  <p className="tabular mt-1 text-xs text-muted">{formatDate(s.created_at)} · {s.phone_masked}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="tabular font-semibold">{money(s)}</p>
                  <div className="mt-1"><TxStatus status={s.status} /></div>
                </div>
              </button>
            )}
          />
          <Pager page={page} pageSize={pageSize} total={data.total} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} />
        </>
      )}

      <Modal open={!!detail} onClose={() => setDetail(null)} title="Détail de la transaction">
        {detail && (
          <dl className="divide-y divide-line text-sm">
            {[
              ["Référence", detail.id],
              ["Statut", <TxStatus key="s" status={detail.status} />],
              ["Date", formatDate(detail.created_at)],
              ["Produit", detail.product_name],
              ["Client", detail.customer_name],
              ["Email", detail.customer_email],
              ["Numéro", `${detail.phone_masked} · ${detail.operator.replace(/_/g, " ")}`],
              ["Montant payé", money(detail)],
              ["Vous recevez", detail.net_amount != null ? formatMoney(detail.net_amount, detail.currency, exponentOf(detail.currency)) : "—"],
            ].map(([k, v]) => (
              <div key={String(k)} className="flex justify-between gap-4 py-2.5">
                <dt className="text-muted">{k}</dt>
                <dd className="tabular min-w-0 break-all text-right font-medium">{v}</dd>
              </div>
            ))}
          </dl>
        )}
      </Modal>
    </>
  );
}
