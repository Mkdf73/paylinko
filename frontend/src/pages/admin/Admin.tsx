import { Ban, CircleCheck, CirclePlus, RotateCcw, ShieldCheck, Users, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { DataTable, Pager, type Column } from "@/components/DataTable";
import { Alert, Modal, PageHeader, PageLoader, Spinner, StatusBadge, TxStatus } from "@/components/ui";
import { api } from "@/lib/api";
import { useCountries, useDocumentTitle } from "@/lib/hooks";
import { exponentOf, formatDate, formatMoney } from "@/lib/money";
import type { AdminKyc, AdminOverview, AdminPayout, AdminTransaction, AdminUser, CurrencyAmount, PageOf } from "@/lib/types";

const DOC_LABEL: Record<string, string> = { id_front: "Recto", id_back: "Verso", selfie: "Selfie" };
const PAYOUT_LABEL: Record<string, string> = { pending_kyc: "Attente KYC", processing: "En cours", success: "Versé", failed: "Échoué" };

function amounts(list: CurrencyAmount[]) {
  if (!list.length) return "0";
  return list.map((a) => formatMoney(a.amount, a.currency, exponentOf(a.currency))).join(" · ");
}

/** Hook commun : charge une page de résultats et permet de recharger après une action. */
function usePaged<T>(path: string, params: Record<string, string>) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [data, setData] = useState<PageOf<T> | null>(null);
  const [error, setError] = useState("");
  const qs = new URLSearchParams(params).toString();
  const load = useCallback(() => {
    api<PageOf<T>>(`${path}?${qs}&page=${page}&page_size=${pageSize}`)
      .then((d) => {
        setData(d);
        setError("");
      })
      .catch((e: Error) => setError(e.message));
  }, [path, qs, page, pageSize]);
  useEffect(load, [load]);
  useEffect(() => setPage(1), [qs]);
  const pager = data ? <Pager page={page} pageSize={pageSize} total={data.total} onPage={setPage} onPageSize={(n) => { setPageSize(n); setPage(1); }} /> : null;
  return { data, error, setError, load, pager };
}

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = window.setTimeout(() => setV(value.trim()), ms);
    return () => window.clearTimeout(t);
  }, [value, ms]);
  return v;
}

function Filters({ children }: { children: ReactNode }) {
  return <div className="mb-4 flex flex-wrap items-center gap-2">{children}</div>;
}

function Search({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <>
      <label htmlFor={id} className="sr-only">{placeholder}</label>
      <input id={id} type="search" className="field h-10 min-h-0 w-full text-sm sm:w-72" placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </>
  );
}

function PillSelect({ id, label, value, options, onChange }: { id: string; label: string; value: string; options: { v: string; l: string }[]; onChange: (v: string) => void }) {
  const current = options.find((o) => o.v === value);
  return (
    <div className="relative">
      <span className="btn-ghost pointer-events-none h-10 min-h-0 rounded-full px-4">
        <CirclePlus className="h-4 w-4" aria-hidden="true" />
        {current && current.v ? current.l : label}
      </span>
      <select id={id} aria-label={label} className="absolute inset-0 cursor-pointer opacity-0" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.v} value={o.v}>{o.l}</option>
        ))}
      </select>
    </div>
  );
}

/* ------------------------------------------------------------------ Vue d'ensemble */

function Stat({ label, value, sub, to }: { label: string; value: string; sub?: string; to?: string }) {
  const inner = (
    <>
      <span className="text-sm font-medium">{label}</span>
      <p className="tabular mt-3 truncate font-sans text-2xl font-bold">{value}</p>
      {sub && <p className="mt-1 truncate text-xs text-muted">{sub}</p>}
    </>
  );
  return to ? (
    <Link to={to} className="card block min-w-0 p-5 transition hover:border-ink/30">{inner}</Link>
  ) : (
    <div className="card min-w-0 p-5">{inner}</div>
  );
}

export function AdminHome() {
  useDocumentTitle("Administration");
  const [o, setO] = useState<AdminOverview | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<AdminOverview>("/api/admin/overview").then(setO).catch((e: Error) => setError(e.message));
  }, []);
  return (
    <>
      <PageHeader title="Vue d'ensemble" subtitle="L'activité de la plateforme aujourd'hui et depuis le lancement." />
      {error && <Alert>{error}</Alert>}
      {!o ? (
        !error && <PageLoader />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Volume du jour" value={amounts(o.volume_today)} sub={`${o.sales_today} vente${o.sales_today > 1 ? "s" : ""} réussie${o.sales_today > 1 ? "s" : ""}`} to="/admin/transactions" />
            <Stat label="Commission du jour" value={amounts(o.commission_today)} sub="10 % des ventes réussies" />
            <Stat label="KYC à traiter" value={String(o.pending_kyc)} sub="Dossiers en attente de décision" to="/admin/kyc" />
            <Stat label="Versements échoués" value={String(o.failed_payouts)} sub="Après 3 relances automatiques" to="/admin/versements" />
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Volume total" value={amounts(o.volume_total)} />
            <Stat label="Commission totale" value={amounts(o.commission_total)} />
            <Stat label="Vendeurs actifs" value={String(o.active_sellers)} sub="Au moins un lien actif" to="/admin/vendeurs" />
            <Stat label="Vendeurs inscrits" value={String(o.total_sellers)} to="/admin/vendeurs" />
          </div>
          {(o.pending_kyc > 0 || o.failed_payouts > 0) && (
            <div className="mt-8 space-y-3">
              {o.pending_kyc > 0 && (
                <Alert tone="wait">
                  {o.pending_kyc} vérification{o.pending_kyc > 1 ? "s" : ""} d&apos;identité en attente : les versements de ces vendeurs sont bloqués. <Link to="/admin/kyc" className="font-semibold underline underline-offset-2">Traiter</Link>
                </Alert>
              )}
              {o.failed_payouts > 0 && (
                <Alert>
                  {o.failed_payouts} versement{o.failed_payouts > 1 ? "s" : ""} en échec. <Link to="/admin/versements" className="font-semibold underline underline-offset-2">Voir et relancer</Link>
                </Alert>
              )}
            </div>
          )}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ KYC */

/** Image protégée : chargée avec le jeton puis affichée via une URL locale (jamais d'URL publique). */
function AuthImage({ docId, alt }: { docId: string; alt: string }) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let alive = true;
    api<Response>(`/api/admin/kyc/documents/${docId}`, { raw: true })
      .then((r) => r.blob())
      .then((b) => {
        url = URL.createObjectURL(b);
        if (alive) setSrc(url);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [docId]);
  if (failed) return <div className="flex aspect-[4/3] items-center justify-center rounded-ctl bg-surface text-xs text-muted">Image indisponible</div>;
  if (!src) return <div className="flex aspect-[4/3] items-center justify-center rounded-ctl bg-surface"><Spinner className="h-4 w-4" /></div>;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="block">
      <img src={src} alt={alt} className="aspect-[4/3] w-full rounded-ctl border border-line object-cover" />
    </a>
  );
}

export function AdminKycPage() {
  useDocumentTitle("Vérifications KYC");
  const { countries } = useCountries();
  const [status, setStatus] = useState("pending");
  const [items, setItems] = useState<AdminKyc[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [rejecting, setRejecting] = useState<AdminKyc | null>(null);
  const [note, setNote] = useState("");
  const [done, setDone] = useState("");

  const load = useCallback(() => {
    setItems(null);
    api<AdminKyc[]>(`/api/admin/kyc?status=${status}`).then(setItems).catch((e: Error) => setError(e.message));
  }, [status]);
  useEffect(load, [load]);

  const approve = async (k: AdminKyc) => {
    setBusy(k.user.id);
    setError("");
    try {
      await api(`/api/admin/kyc/${k.user.id}/approve`, { method: "POST" });
      setDone(`Identité de ${k.user.full_name} validée : ses versements en attente partent maintenant.`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const reject = async (e: FormEvent) => {
    e.preventDefault();
    if (!rejecting) return;
    setBusy(rejecting.user.id);
    try {
      await api(`/api/admin/kyc/${rejecting.user.id}/reject`, { body: { note: note.trim() || null } });
      setDone(`Dossier de ${rejecting.user.full_name} refusé. Le vendeur voit le motif dans son profil.`);
      setRejecting(null);
      load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy("");
    }
  };

  return (
    <>
      <PageHeader title="Vérifications KYC" subtitle="Contrôlez les pièces d'identité des vendeurs. La validation libère immédiatement leurs versements en attente." />
      <Filters>
        <PillSelect id="kyc-status" label="Statut" value={status} onChange={setStatus} options={[{ v: "pending", l: "En attente" }, { v: "approved", l: "Validés" }, { v: "rejected", l: "Refusés" }]} />
      </Filters>
      {done && <div className="mb-4"><Alert tone="ok">{done}</Alert></div>}
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!items ? (
        <PageLoader />
      ) : !items.length ? (
        <div className="card px-6 py-16 text-center font-medium">{status === "pending" ? "Aucun dossier à traiter" : "Aucun dossier"}</div>
      ) : (
        <ul className="space-y-4">
          {items.map((k) => (
            <li key={k.user.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold">{k.user.full_name}</p>
                  <p className="truncate text-sm text-muted">{k.user.email} · {countries.find((c) => c.code === k.user.country)?.name ?? k.user.country}</p>
                  {k.documents[0] && <p className="tabular mt-1 text-xs text-muted">Envoyé le {formatDate(k.documents[0].created_at)}</p>}
                  {k.user.kyc_note && <p className="mt-2 text-sm text-bad-fg">Motif : {k.user.kyc_note}</p>}
                </div>
                <StatusBadge status={k.user.kyc_status} label={({ none: "Non envoyé", pending: "En attente", approved: "Validé", rejected: "Refusé" } as Record<string, string>)[k.user.kyc_status]} />
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-3">
                {k.documents.map((d) => (
                  <figure key={d.id}>
                    <AuthImage docId={d.id} alt={`${DOC_LABEL[d.kind] ?? d.kind} de ${k.user.full_name}`} />
                    <figcaption className="mt-1.5 text-xs font-medium text-muted">{DOC_LABEL[d.kind] ?? d.kind}</figcaption>
                  </figure>
                ))}
              </div>
              {k.user.kyc_status === "pending" && (
                <div className="mt-4 flex flex-wrap justify-end gap-2">
                  <button type="button" className="btn-ghost" onClick={() => { setNote(""); setRejecting(k); }} disabled={!!busy}>
                    <X className="h-4 w-4" aria-hidden="true" /> Refuser
                  </button>
                  <button type="button" className="btn-primary" onClick={() => approve(k)} disabled={!!busy}>
                    {busy === k.user.id ? <Spinner className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" aria-hidden="true" />} Valider l&apos;identité
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <Modal open={!!rejecting} onClose={() => setRejecting(null)} title="Refuser le dossier">
        <form onSubmit={reject} className="space-y-4">
          <div>
            <label htmlFor="kyc-note" className="label">Motif communiqué au vendeur</label>
            <textarea id="kyc-note" className="field min-h-[96px] py-2" maxLength={500} placeholder="Ex. : photo du recto floue, merci de la reprendre en pleine lumière." value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setRejecting(null)}>Annuler</button>
            <button type="submit" className="btn-danger" disabled={!!busy}>{busy ? <Spinner className="h-4 w-4" /> : "Refuser"}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/* ------------------------------------------------------------------ Versements */

export function AdminPayoutsPage() {
  useDocumentTitle("Versements");
  const [status, setStatus] = useState("failed");
  const { data, error, setError, load, pager } = usePaged<AdminPayout>("/api/admin/payouts", { status });
  const [busy, setBusy] = useState("");
  const [done, setDone] = useState("");

  const retry = async (p: AdminPayout) => {
    setBusy(p.id);
    setDone("");
    try {
      const r = await api<AdminPayout>(`/api/admin/payouts/${p.id}/retry`, { method: "POST" });
      setDone(r.status === "success" ? `Versement de ${formatMoney(r.net_amount, r.currency, exponentOf(r.currency))} à ${r.seller_name} réussi.` : `Versement à ${r.seller_name} relancé.`);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  const money = (p: AdminPayout) => formatMoney(p.net_amount, p.currency, exponentOf(p.currency));
  const columns: Column<AdminPayout>[] = [
    { key: "status", header: "Statut", cell: (p) => (p.status === "pending_kyc" || p.status === "processing" ? <StatusBadge status={p.status} label={PAYOUT_LABEL[p.status]} /> : <TxStatus status={p.status} failedLabel="Échoué" />) },
    { key: "date", header: "Date", cell: (p) => <span className="tabular">{formatDate(p.completed_at ?? p.created_at)}</span> },
    { key: "seller", header: "Vendeur", cell: (p) => <span className="block max-w-[180px] truncate" title={p.seller_email}>{p.seller_name}</span> },
    { key: "to", header: "Vers", cell: (p) => <span className="tabular">{p.phone_masked}</span> },
    { key: "net", header: "Montant", cell: (p) => <span className="tabular font-semibold">{money(p)}</span> },
    { key: "err", header: "Erreur", className: "hidden min-[1400px]:table-cell", cell: (p) => <span className="block max-w-[220px] truncate text-muted" title={p.last_error ?? ""}>{p.last_error ?? "—"} {p.attempts > 0 && `(${p.attempts} essai${p.attempts > 1 ? "s" : ""})`}</span> },
    {
      key: "act",
      header: "",
      className: "w-32 whitespace-nowrap text-right",
      cell: (p) =>
        p.status === "failed" ? (
          <button type="button" className="btn-ghost h-9 min-h-0 whitespace-nowrap rounded-full px-3 text-sm" onClick={() => retry(p)} disabled={!!busy} aria-label={`Relancer le versement à ${p.seller_name}`}>
            {busy === p.id ? <Spinner className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" aria-hidden="true" />} Relancer
          </button>
        ) : null,
    },
  ];

  return (
    <>
      <PageHeader title="Versements" subtitle="Chaque versement est relancé 3 fois automatiquement. Ceux qui échouent encore attendent ici votre relance manuelle." />
      <Filters>
        <PillSelect id="po-status" label="Statut" value={status} onChange={setStatus} options={[{ v: "failed", l: "Échoués" }, { v: "pending_kyc", l: "Attente KYC" }, { v: "processing", l: "En cours" }, { v: "success", l: "Versés" }, { v: "", l: "Tous" }]} />
      </Filters>
      {done && <div className="mb-4"><Alert tone="ok">{done}</Alert></div>}
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!data ? (
        <PageLoader />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data.items}
            empty={status === "failed" ? "Aucun versement en échec" : "Aucun versement"}
            mobile={(p) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{p.seller_name}</p>
                    <p className="tabular text-xs text-muted">{formatDate(p.completed_at ?? p.created_at)} · {p.phone_masked}</p>
                  </div>
                  <p className="tabular shrink-0 font-semibold">{money(p)}</p>
                </div>
                {p.last_error && <p className="text-xs text-bad-fg">{p.last_error}</p>}
                <div className="flex items-center justify-between">
                  <TxStatus status={p.status} failedLabel="Échoué" />
                  {p.status === "failed" && (
                    <button type="button" className="btn-ghost h-9 min-h-0 rounded-full px-3 text-sm" onClick={() => retry(p)} disabled={!!busy}>
                      <RotateCcw className="h-4 w-4" aria-hidden="true" /> Relancer
                    </button>
                  )}
                </div>
              </div>
            )}
          />
          {pager}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ Transactions */

export function AdminTransactionsPage() {
  useDocumentTitle("Transactions");
  const [q, setQ] = useState("");
  const query = useDebounced(q);
  const [status, setStatus] = useState("");
  const { data, error, pager } = usePaged<AdminTransaction>("/api/admin/transactions", { ...(status ? { status } : {}), ...(query ? { q: query } : {}) });
  const fmt = (t: AdminTransaction, v: number | null) => (v == null ? "—" : formatMoney(v, t.currency, exponentOf(t.currency)));
  const columns: Column<AdminTransaction>[] = [
    { key: "status", header: "Statut", cell: (t) => <TxStatus status={t.status} /> },
    { key: "date", header: "Date", cell: (t) => <span className="tabular">{formatDate(t.created_at)}</span> },
    { key: "seller", header: "Vendeur", cell: (t) => <span className="block max-w-[150px] truncate">{t.seller_name}</span> },
    { key: "client", header: "Client", className: "hidden xl:table-cell", cell: (t) => <span className="block max-w-[150px] truncate">{t.customer_name}</span> },
    { key: "phone", header: "Numéro", className: "hidden min-[1400px]:table-cell", cell: (t) => <span className="tabular">{t.phone_masked}</span> },
    { key: "amount", header: "Montant", cell: (t) => <span className="tabular">{fmt(t, t.amount)}</span> },
    { key: "fee", header: "Commission", cell: (t) => <span className="tabular text-muted">{fmt(t, t.commission_amount)}</span> },
    { key: "payout", header: "Versement", cell: (t) => (t.payout_status ? <StatusBadge status={t.payout_status} label={PAYOUT_LABEL[t.payout_status]} /> : <span className="text-muted">—</span>) },
  ];
  return (
    <>
      <PageHeader title="Transactions" subtitle="Tous les paiements de la plateforme, avec la commission prélevée et l'état du versement." />
      <Filters>
        <Search id="atx-search" value={q} onChange={setQ} placeholder="Vendeur, client, email, produit…" />
        <PillSelect id="atx-status" label="Statut" value={status} onChange={setStatus} options={[{ v: "", l: "Tous" }, { v: "success", l: "Succès" }, { v: "pending", l: "En attente" }, { v: "failed", l: "Non collecté" }]} />
      </Filters>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!data ? (
        <PageLoader />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data.items}
            empty="Aucune transaction"
            mobile={(t) => (
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-medium">{t.seller_name}</p>
                  <p className="truncate text-xs text-muted">{t.product_name} · {t.customer_name}</p>
                  <p className="tabular mt-1 text-xs text-muted">{formatDate(t.created_at)}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="tabular font-semibold">{fmt(t, t.amount)}</p>
                  <p className="tabular text-xs text-muted">dont {fmt(t, t.commission_amount)}</p>
                  <div className="mt-1"><TxStatus status={t.status} /></div>
                </div>
              </div>
            )}
          />
          {pager}
        </>
      )}
    </>
  );
}

/* ------------------------------------------------------------------ Vendeurs */

export function AdminUsersPage() {
  useDocumentTitle("Vendeurs");
  const { countries } = useCountries();
  const [q, setQ] = useState("");
  const query = useDebounced(q);
  const { data, error, setError, load, pager } = usePaged<AdminUser>("/api/admin/users", query ? { q: query } : {});
  const [target, setTarget] = useState<AdminUser | null>(null);
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api(`/api/admin/users/${target.id}/${target.is_blocked ? "unblock" : "block"}`, { method: "POST" });
      setTarget(null);
      load();
    } catch (e) {
      setError((e as Error).message);
      setTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const kyc = (u: AdminUser) => <StatusBadge status={u.kyc_status} label={{ none: "Non envoyé", pending: "En attente", approved: "Validé", rejected: "Refusé" }[u.kyc_status]} />;
  const action = (u: AdminUser) =>
    u.role === "admin" ? null : (
      <button type="button" className="btn-ghost h-9 min-h-0 rounded-full px-3 text-sm" onClick={() => setTarget(u)} aria-label={`${u.is_blocked ? "Débloquer" : "Bloquer"} ${u.full_name}`}>
        {u.is_blocked ? <CircleCheck className="h-4 w-4" aria-hidden="true" /> : <Ban className="h-4 w-4" aria-hidden="true" />}
        {u.is_blocked ? "Débloquer" : "Bloquer"}
      </button>
    );
  const columns: Column<AdminUser>[] = [
    { key: "name", header: "Nom", cell: (u) => <span className="block max-w-[180px] truncate font-medium">{u.full_name}{u.is_blocked && <span className="ml-2 text-xs font-semibold text-bad-fg">Bloqué</span>}</span> },
    { key: "email", header: "Email", cell: (u) => <span className="block max-w-[220px] truncate">{u.email}</span> },
    { key: "country", header: "Pays", className: "hidden xl:table-cell", cell: (u) => countries.find((c) => c.code === u.country)?.name ?? u.country },
    { key: "kyc", header: "KYC", cell: kyc },
    { key: "products", header: "Liens", cell: (u) => <span className="tabular">{u.products_count}</span> },
    { key: "sales", header: "Ventes", cell: (u) => <span className="tabular">{u.sales_count}</span> },
    { key: "since", header: "Inscrit le", className: "hidden min-[1400px]:table-cell", cell: (u) => <span className="tabular">{formatDate(u.created_at)}</span> },
    { key: "act", header: "", className: "w-32 text-right", cell: action },
  ];
  return (
    <>
      <PageHeader title="Vendeurs" subtitle="Comptes inscrits. Un compte bloqué ne peut plus se connecter, ses liens sont désactivés et ses versements suspendus." />
      <Filters>
        <Search id="usr-search" value={q} onChange={setQ} placeholder="Nom ou email…" />
      </Filters>
      {error && <div className="mb-4"><Alert>{error}</Alert></div>}
      {!data ? (
        <PageLoader />
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={data.items}
            empty={<span className="inline-flex items-center gap-2"><Users className="h-4 w-4" aria-hidden="true" /> Aucun vendeur</span>}
            mobile={(u) => (
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate font-medium">{u.full_name}{u.is_blocked && <span className="ml-2 text-xs font-semibold text-bad-fg">Bloqué</span>}</p>
                    <p className="truncate text-xs text-muted">{u.email}</p>
                  </div>
                  {kyc(u)}
                </div>
                <div className="flex items-center justify-between text-xs text-muted">
                  <span className="tabular">{u.products_count} lien{u.products_count > 1 ? "s" : ""} · {u.sales_count} vente{u.sales_count > 1 ? "s" : ""}</span>
                  {action(u)}
                </div>
              </div>
            )}
          />
          {pager}
        </>
      )}

      <Modal open={!!target} onClose={() => setTarget(null)} title={target?.is_blocked ? "Débloquer ce compte ?" : "Bloquer ce compte ?"}>
        {target && (
          <div className="space-y-4">
            <p className="text-sm text-muted">
              {target.is_blocked
                ? `${target.full_name} pourra de nouveau se connecter et vendre.`
                : `${target.full_name} sera déconnecté, ses liens de paiement ne seront plus disponibles et ses versements seront suspendus.`}
            </p>
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-ghost" onClick={() => setTarget(null)}>Annuler</button>
              <button type="button" className={target.is_blocked ? "btn-primary" : "btn-danger"} onClick={toggle} disabled={busy}>
                {busy ? <Spinner className="h-4 w-4" /> : target.is_blocked ? "Débloquer" : "Bloquer"}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
