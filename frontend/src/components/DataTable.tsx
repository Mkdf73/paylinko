import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronsUpDown } from "lucide-react";
import type { ReactNode } from "react";

export type Column<T> = { key: string; header: string; cell: (row: T) => ReactNode; className?: string };

/** Tableau fin (en-têtes gris, lignes séparées), comme le tableau des transactions des captures. Cartes sur téléphone. */
export function DataTable<T extends { id: string }>({ columns, rows, empty, mobile }: { columns: Column<T>[]; rows: T[]; empty: ReactNode; mobile: (row: T) => ReactNode }) {
  if (!rows.length) return <div className="card px-6 py-16 text-center font-medium">{empty}</div>;
  return (
    <>
      <div className="card hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-line text-left">
              {columns.map((c) => (
                <th key={c.key} scope="col" className={`whitespace-nowrap px-4 py-3 font-medium text-muted ${c.className ?? ""}`}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="border-b border-line last:border-0 hover:bg-surface">
                {columns.map((c) => (
                  <td key={c.key} className={`whitespace-nowrap px-4 py-3.5 ${c.className ?? ""}`}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="space-y-3 md:hidden">
        {rows.map((r) => (
          <li key={r.id} className="card p-4">
            {mobile(r)}
          </li>
        ))}
      </ul>
    </>
  );
}

/** Pied de tableau : « Lignes par page » et « Page 1 / 6 » avec boutons « ‹ › ». */
export function Pager({ page, pageSize, total, onPage, onPageSize }: { page: number; pageSize: number; total: number; onPage: (p: number) => void; onPageSize: (n: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const btn = "flex h-10 w-10 items-center justify-center rounded-full border border-line hover:bg-surface disabled:opacity-40 disabled:hover:bg-transparent";
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1 text-sm">
      <div className="flex items-center gap-3">
        <label htmlFor="page-size" className="font-medium">Lignes par page</label>
        <div className="relative">
          <select id="page-size" className="field h-10 min-h-0 w-20 appearance-none pr-8 text-sm" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
            {[10, 20, 50].map((n) => (
              <option key={n} value={n}>{n}</option>
            ))}
          </select>
          <ChevronsUpDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" aria-hidden="true" />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className="tabular mr-2 font-medium">Page {page} / {pages}</span>
        <button type="button" className={btn} onClick={() => onPage(1)} disabled={page <= 1} aria-label="Première page"><ChevronsLeft className="h-4 w-4" aria-hidden="true" /></button>
        <button type="button" className={btn} onClick={() => onPage(page - 1)} disabled={page <= 1} aria-label="Page précédente"><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
        <button type="button" className={btn} onClick={() => onPage(page + 1)} disabled={page >= pages} aria-label="Page suivante"><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
        <button type="button" className={btn} onClick={() => onPage(pages)} disabled={page >= pages} aria-label="Dernière page"><ChevronsRight className="h-4 w-4" aria-hidden="true" /></button>
      </div>
    </div>
  );
}
