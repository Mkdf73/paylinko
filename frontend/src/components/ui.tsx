import { AlertCircle, Check, ChevronRight, Clock3, Copy, Loader2, TriangleAlert, X } from "lucide-react";
import { Link } from "react-router-dom";
import { useEffect, useId, useState, type ReactNode } from "react";

/** Logo PayLinko : deux maillons (lien de paiement), noir et terracotta. */
export function Logo({ light = false, className = "" }: { light?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-[22px] font-semibold tracking-tight ${light ? "text-white" : "text-ink"} ${className}`}>
      <svg viewBox="0 0 28 28" className="h-7 w-7 shrink-0" aria-hidden="true">
        <rect x="2" y="9" width="15" height="10" rx="5" fill="none" stroke="currentColor" strokeWidth="3.2" />
        <rect x="11" y="9" width="15" height="10" rx="5" fill="none" className="stroke-accent" strokeWidth="3.2" />
      </svg>
      PayLinko
    </span>
  );
}

export function Spinner({ className = "h-5 w-5" }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} aria-hidden="true" />;
}

export function PageLoader() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center text-ink" role="status">
      <Spinner className="h-8 w-8" />
      <span className="sr-only">Chargement…</span>
    </div>
  );
}

export function Field({ label, error, hint, children, id }: { label: string; error?: string; hint?: ReactNode; children: (id: string) => ReactNode; id?: string }) {
  const auto = useId();
  const fid = id ?? auto;
  return (
    <div>
      <label htmlFor={fid} className="label">
        {label}
      </label>
      {children(fid)}
      {hint && !error && <p className="mt-1.5 text-xs text-muted">{hint}</p>}
      {error && (
        <p className="mt-1.5 text-xs font-medium text-bad-fg" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

export function Alert({ tone = "bad", children }: { tone?: "bad" | "ok" | "wait" | "info"; children: ReactNode }) {
  const cls = { bad: "bg-bad-bg text-bad-fg", ok: "bg-ok-bg text-ok-fg", wait: "bg-wait-bg text-wait-fg", info: "bg-surface text-ink" }[tone];
  return (
    <div className={`flex items-start gap-2 rounded-ctl px-3.5 py-3 text-sm ${cls}`} role={tone === "bad" ? "alert" : "status"}>
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  success: { label: "Succès", cls: "border-ok-fg/25 bg-ok-bg text-ok-fg" },
  pending: { label: "En attente", cls: "border-wait-fg/25 bg-wait-bg text-wait-fg" },
  processing: { label: "En cours", cls: "border-wait-fg/25 bg-wait-bg text-wait-fg" },
  pending_kyc: { label: "KYC requis", cls: "border-wait-fg/25 bg-wait-bg text-wait-fg" },
  failed: { label: "Échoué", cls: "border-bad-fg/25 bg-bad-bg text-bad-fg" },
  approved: { label: "Validé", cls: "border-ok-fg/25 bg-ok-bg text-ok-fg" },
  rejected: { label: "Refusé", cls: "border-bad-fg/25 bg-bad-bg text-bad-fg" },
  none: { label: "Non envoyé", cls: "border-line bg-surface text-muted" },
  active: { label: "Actif", cls: "border-ok-fg/25 bg-ok-bg text-ok-fg" },
  inactive: { label: "Inactif", cls: "border-line bg-surface text-muted" },
};

/** Pastille (ex. « Actif ») : petit badge vert bordé, comme sur la fiche du lien de paiement. */
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const s = STATUS[status] ?? { label: status, cls: "border-line bg-surface text-muted" };
  return <span className={`inline-flex items-center whitespace-nowrap rounded-md border px-2 py-0.5 text-xs font-semibold ${s.cls}`}>{label ?? s.label}</span>;
}

const TX: Record<string, { label: string; icon: typeof Check; cls: string }> = {
  success: { label: "Succès", icon: Check, cls: "text-ink" },
  pending: { label: "En attente", icon: Clock3, cls: "text-ink" },
  processing: { label: "En cours", icon: Clock3, cls: "text-ink" },
  pending_kyc: { label: "KYC requis", icon: Clock3, cls: "text-ink" },
  failed: { label: "Non collecté", icon: TriangleAlert, cls: "text-ink" },
};

/** Statut de transaction : icône + texte (« ✓ Succès », « ⚠ Non collecté ») comme dans le tableau des transactions. */
export function TxStatus({ status, failedLabel }: { status: string; failedLabel?: string }) {
  const t = TX[status] ?? TX.pending;
  const Icon = t.icon;
  return (
    <span className={`inline-flex items-center gap-2 whitespace-nowrap text-sm ${t.cls}`}>
      <Icon className={`h-4 w-4 ${status === "success" ? "text-ok-fg" : status === "failed" ? "text-muted" : "text-wait-fg"}`} aria-hidden="true" />
      {status === "failed" && failedLabel ? failedLabel : t.label}
    </span>
  );
}

export function CopyButton({ value, label = "Copier", className = "" }: { value: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className={`btn-ghost ${className}`}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
        } catch {
          /* presse-papiers refusé : l'utilisateur peut sélectionner le texte */
        }
        setDone(true);
        setTimeout(() => setDone(false), 1600);
      }}
    >
      {done ? <Check className="h-4 w-4 text-ok-fg" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
      <span>{done ? "Copié" : label}</span>
    </button>
  );
}

export function Modal({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-surface-card p-6 shadow-2xl sm:rounded-2xl sm:p-8 ${wide ? "sm:max-w-2xl" : "sm:max-w-lg"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold tracking-tight">{title}</h2>
          <button type="button" onClick={onClose} className="-m-2 flex min-h-touch min-w-touch items-center justify-center rounded-full text-ink hover:bg-surface" aria-label="Fermer">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: { icon: ReactNode; title: string; text?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-line text-ink">{icon}</div>
      <p className="font-semibold">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-muted">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

/** En-tête de page : petit titre en capitales grises + phrase d'explication (comme « TRANSACTIONS »). */
export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div className="min-w-0">
        <h1 className="eyebrow font-sans">{title}</h1>
        {subtitle && <p className="mt-1 text-[15px] text-ink/80">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

/** Fil d'Ariane de la barre du haut : « Tableau de bord › Transactions ». */
export function Breadcrumbs({ items }: { items: { label: string; to?: string }[] }) {
  return (
    <nav aria-label="Fil d'Ariane" className="min-w-0">
      <ol className="flex min-w-0 items-center gap-2 text-sm">
        {items.map((it, i) => (
          <li key={it.label + i} className="flex min-w-0 items-center gap-2">
            {i > 0 && <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden="true" />}
            {it.to && i < items.length - 1 ? (
              <Link to={it.to} className="truncate text-slate-link hover:text-ink">
                {it.label}
              </Link>
            ) : (
              <span className="truncate font-medium text-ink" aria-current={i === items.length - 1 ? "page" : undefined}>
                {it.label}
              </span>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
