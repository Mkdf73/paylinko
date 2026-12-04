import { AlertCircle, Check, Copy, Loader2, X } from "lucide-react";
import { useEffect, useId, useState, type ReactNode } from "react";

export function Logo({ light = false, className = "" }: { light?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-xl font-bold tracking-tight ${light ? "text-white" : "text-ink"} ${className}`}>
      <svg viewBox="0 0 32 32" className="h-8 w-8 shrink-0" aria-hidden="true">
        <rect width="32" height="32" rx="9" className="fill-primary" />
        <path d="M11 9h6.5a5.5 5.5 0 0 1 0 11H14v3.5" stroke="white" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="22.5" cy="23" r="2.6" className="fill-acid" />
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
    <div className="flex min-h-[40vh] items-center justify-center text-primary" role="status">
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
  const cls = { bad: "bg-bad-bg text-bad-fg", ok: "bg-ok-bg text-ok-fg", wait: "bg-wait-bg text-wait-fg", info: "bg-primary-soft text-primary-hover" }[tone];
  return (
    <div className={`flex items-start gap-2 rounded-ctl px-3.5 py-3 text-sm ${cls}`} role={tone === "bad" ? "alert" : "status"}>
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div>{children}</div>
    </div>
  );
}

const STATUS: Record<string, { label: string; cls: string }> = {
  success: { label: "Réussi", cls: "bg-ok-bg text-ok-fg" },
  pending: { label: "En attente", cls: "bg-wait-bg text-wait-fg" },
  processing: { label: "En cours", cls: "bg-wait-bg text-wait-fg" },
  pending_kyc: { label: "KYC requis", cls: "bg-wait-bg text-wait-fg" },
  failed: { label: "Échoué", cls: "bg-bad-bg text-bad-fg" },
  approved: { label: "Validé", cls: "bg-ok-bg text-ok-fg" },
  rejected: { label: "Refusé", cls: "bg-bad-bg text-bad-fg" },
  none: { label: "Non envoyé", cls: "bg-surface text-muted" },
  active: { label: "Actif", cls: "bg-ok-bg text-ok-fg" },
  inactive: { label: "Désactivé", cls: "bg-surface text-muted" },
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const s = STATUS[status] ?? { label: status, cls: "bg-surface text-muted" };
  return <span className={`inline-flex items-center whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${s.cls}`}>{label ?? s.label}</span>;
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
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/60 sm:items-center sm:p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={`max-h-[92vh] w-full overflow-y-auto rounded-t-card bg-surface-card p-5 shadow-2xl sm:rounded-card sm:p-6 ${wide ? "sm:max-w-2xl" : "sm:max-w-md"}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          <h2 className="text-xl font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="-m-2 flex min-h-touch min-w-touch items-center justify-center rounded-ctl text-muted hover:bg-surface" aria-label="Fermer">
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
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-card bg-primary-soft text-primary">{icon}</div>
      <p className="font-semibold">{title}</p>
      {text && <p className="mt-1 max-w-sm text-sm text-muted">{text}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}
