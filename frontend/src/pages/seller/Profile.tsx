import { CircleCheck, Clock, ShieldCheck, ShieldX } from "lucide-react";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Dropzone } from "@/components/Dropzone";
import { Alert, Modal, PageHeader, Spinner, StatusBadge } from "@/components/ui";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useCountries, useDocumentTitle } from "@/lib/hooks";
import { formatDate } from "@/lib/money";
import type { KycDoc, User } from "@/lib/types";

const KYC_LABEL: Record<string, string> = { approved: "Identité vérifiée", pending: "Vérification en cours", rejected: "Vérification refusée", none: "Non vérifiée" };
const DOC_LABEL: Record<string, string> = { id_front: "Pièce d'identité (recto)", id_back: "Pièce d'identité (verso)", selfie: "Selfie avec la pièce" };
const IMAGE_ACCEPT = "image/jpeg,image/png,image/webp";
const MAX_MB = 8;

/** Bloc de section façon captures : titre + texte à gauche, contenu à droite. */
function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return (
    <section className="grid gap-4 border-b border-line py-8 md:grid-cols-[260px_minmax(0,1fr)] md:gap-10">
      <div>
        <h2 className="font-sans text-base font-semibold">{title}</h2>
        {text && <p className="mt-1 text-sm text-muted">{text}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Saved({ show }: { show: boolean }) {
  return show ? (
    <span className="inline-flex items-center gap-1.5 text-sm text-brand" role="status">
      <CircleCheck className="h-4 w-4" aria-hidden="true" /> Enregistré
    </span>
  ) : null;
}

/* ------------------------------------------------------------------ Informations */

function IdentityForm({ user, onSaved }: { user: User; onSaved: (u: User) => void }) {
  const [name, setName] = useState(user.full_name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setError("Indiquez votre nom complet.");
    setBusy(true);
    setError("");
    try {
      onSaved(await api<User>("/api/me", { method: "PATCH", body: { full_name: name.trim() } }));
      setOk(true);
      window.setTimeout(() => setOk(false), 2500);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="max-w-md space-y-4" noValidate>
      <div>
        <label htmlFor="pf-name" className="label">Nom complet</label>
        <input id="pf-name" className="field" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
      </div>
      <div>
        <label htmlFor="pf-email" className="label">Email</label>
        <input id="pf-email" className="field bg-surface text-muted" value={user.email} readOnly aria-describedby="pf-email-hint" />
        <p id="pf-email-hint" className="mt-1.5 text-xs text-muted">L&apos;adresse email sert d&apos;identifiant et ne peut pas être modifiée.</p>
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={busy || name.trim() === user.full_name}>
          {busy ? <Spinner className="h-4 w-4" /> : "Enregistrer"}
        </button>
        <Saved show={ok} />
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ Compte de réception */

function PayoutForm({ user, onSaved }: { user: User; onSaved: (u: User) => void }) {
  const { countries } = useCountries();
  const [f, setF] = useState({ country: user.country, payout_operator: user.payout_operator ?? "", payout_phone: user.payout_phone ? `+${user.payout_phone}` : "" });
  const [confirm, setConfirm] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const country = countries.find((c) => c.code === f.country);
  const operators = country?.operators.filter((o) => o.payouts) ?? [];
  const changed = f.country !== user.country || f.payout_operator !== (user.payout_operator ?? "") || f.payout_phone.replace(/\D/g, "") !== (user.payout_phone ?? "");

  const ask = (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!f.payout_operator) return setError("Choisissez l'opérateur qui recevra vos versements.");
    if (f.payout_phone.replace(/\D/g, "").length < 6) return setError("Numéro de réception trop court.");
    setPassword("");
    setConfirm(true);
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const body: Record<string, string> = { payout_operator: f.payout_operator, payout_phone: f.payout_phone, current_password: password };
      if (f.country !== user.country) body.country = f.country;
      const u = await api<User>("/api/me", { method: "PATCH", body });
      onSaved(u);
      setF({ country: u.country, payout_operator: u.payout_operator ?? "", payout_phone: u.payout_phone ? `+${u.payout_phone}` : "" });
      setConfirm(false);
      setOk(true);
      window.setTimeout(() => setOk(false), 2500);
    } catch (err) {
      setError((err as Error).message);
      setConfirm(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <form onSubmit={ask} className="max-w-md space-y-4" noValidate>
        <div>
          <label htmlFor="pf-country" className="label">Pays</label>
          <select id="pf-country" className="field" value={f.country} onChange={(e) => setF({ ...f, country: e.target.value, payout_operator: "" })}>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>{c.name} ({c.currency})</option>
            ))}
          </select>
          {f.country !== user.country && <p className="mt-1.5 text-xs text-wait-fg">Changer de pays change votre devise. C&apos;est impossible si vous avez déjà créé des liens de paiement.</p>}
        </div>
        <div>
          <label htmlFor="pf-op" className="label">Opérateur de réception</label>
          <select id="pf-op" className="field" value={f.payout_operator} onChange={(e) => setF({ ...f, payout_operator: e.target.value })}>
            <option value="">Choisir opérateur</option>
            {operators.map((o) => (
              <option key={o.code} value={o.code}>{o.name}</option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="pf-phone" className="label">Numéro Mobile Money</label>
          <input id="pf-phone" type="tel" inputMode="tel" className="field tabular" autoComplete="tel" placeholder={country ? `+${country.prefix} …` : ""} value={f.payout_phone} onChange={(e) => setF({ ...f, payout_phone: e.target.value })} />
          <p className="mt-1.5 text-xs text-muted">Vos versements partent sur ce numéro. Par sécurité, votre mot de passe vous sera demandé.</p>
        </div>
        {error && <Alert>{error}</Alert>}
        <div className="flex items-center gap-3">
          <button type="submit" className="btn-primary" disabled={!changed}>Modifier le compte</button>
          <Saved show={ok} />
        </div>
      </form>

      <Modal open={confirm} onClose={() => setConfirm(false)} title="Confirmer avec votre mot de passe">
        <form onSubmit={save} className="space-y-4">
          <p className="text-sm text-muted">Vos prochains versements seront envoyés au <span className="tabular font-medium text-ink">{f.payout_phone}</span>.</p>
          <div>
            <label htmlFor="pf-confirm" className="label">Mot de passe actuel</label>
            <input id="pf-confirm" type="password" className="field" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-ghost" onClick={() => setConfirm(false)}>Annuler</button>
            <button type="submit" className="btn-primary" disabled={busy || !password}>
              {busy ? <Spinner className="h-4 w-4" /> : "Confirmer"}
            </button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/* ------------------------------------------------------------------ Mot de passe */

function PasswordForm() {
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [ok, setOk] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (f.next.length < 8) return setError("Le nouveau mot de passe doit contenir au moins 8 caractères.");
    if (f.next !== f.again) return setError("Les deux mots de passe ne correspondent pas.");
    setBusy(true);
    try {
      await api("/api/me/password", { body: { current_password: f.current, new_password: f.next } });
      setF({ current: "", next: "", again: "" });
      setOk(true);
      window.setTimeout(() => setOk(false), 2500);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="max-w-md space-y-4" noValidate>
      <div>
        <label htmlFor="pw-current" className="label">Mot de passe actuel</label>
        <input id="pw-current" type="password" className="field" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} />
      </div>
      <div>
        <label htmlFor="pw-next" className="label">Nouveau mot de passe</label>
        <input id="pw-next" type="password" className="field" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} />
      </div>
      <div>
        <label htmlFor="pw-again" className="label">Confirmer le nouveau mot de passe</label>
        <input id="pw-again" type="password" className="field" autoComplete="new-password" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} />
      </div>
      {error && <Alert>{error}</Alert>}
      <div className="flex items-center gap-3">
        <button type="submit" className="btn-primary" disabled={busy || !f.current || !f.next}>
          {busy ? <Spinner className="h-4 w-4" /> : "Changer le mot de passe"}
        </button>
        <Saved show={ok} />
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ KYC */

function KycBlock({ user, onSaved }: { user: User; onSaved: (u: User) => void }) {
  const [docs, setDocs] = useState<KycDoc[]>([]);
  const [files, setFiles] = useState<Record<string, File | null>>({ id_front: null, id_back: null, selfie: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [resend, setResend] = useState(false);

  useEffect(() => {
    api<KycDoc[]>("/api/me/kyc").then(setDocs).catch(() => undefined);
  }, [user.kyc_status]);

  const pick = (k: string) => (f: File | null) => {
    setError("");
    if (f && !IMAGE_ACCEPT.split(",").includes(f.type)) return setError("Format non accepté : envoyez une photo JPG, PNG ou WebP.");
    if (f && f.size > MAX_MB * 1024 * 1024) return setError(`Image trop lourde (${MAX_MB} Mo maximum).`);
    setFiles((p) => ({ ...p, [k]: f }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!files.id_front || !files.id_back || !files.selfie) return setError("Ajoutez les trois photos demandées.");
    const form = new FormData();
    Object.entries(files).forEach(([k, f]) => f && form.append(k, f));
    setBusy(true);
    setError("");
    try {
      onSaved(await api<User>("/api/me/kyc", { form }));
      setFiles({ id_front: null, id_back: null, selfie: null });
      setResend(false);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const status = user.kyc_status;
  const showForm = status === "none" || status === "rejected" || (status === "pending" && resend);

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 rounded-card border border-line p-4">
        {status === "approved" ? (
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand" aria-hidden="true" />
        ) : status === "rejected" ? (
          <ShieldX className="mt-0.5 h-5 w-5 shrink-0 text-bad-fg" aria-hidden="true" />
        ) : status === "pending" ? (
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-wait-fg" aria-hidden="true" />
        ) : (
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-muted" aria-hidden="true" />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-medium">Statut</p>
            <StatusBadge status={status} label={KYC_LABEL[status]} />
          </div>
          <p className="mt-1 text-sm text-muted">
            {status === "approved" && "Votre identité est vérifiée : chaque vente est versée immédiatement sur votre Mobile Money."}
            {status === "pending" && "Nos équipes vérifient vos documents, généralement sous 24 h. Vos versements partiront automatiquement dès la validation."}
            {status === "rejected" && "Vos documents n'ont pas pu être validés. Corrigez le point ci-dessous puis renvoyez-les."}
            {status === "none" && "Envoyez votre pièce d'identité pour recevoir vos versements. Vos ventes sont déjà enregistrées et vos gains vous attendent."}
          </p>
          {status === "rejected" && user.kyc_note && (
            <p className="mt-3 rounded-ctl bg-bad-bg px-3 py-2 text-sm text-bad-fg"><span className="font-medium">Motif :</span> {user.kyc_note}</p>
          )}
        </div>
      </div>

      {docs.length > 0 && !showForm && (
        <ul className="divide-y divide-line rounded-card border border-line text-sm">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <span>{DOC_LABEL[d.kind] ?? d.kind}</span>
              <span className="tabular text-xs text-muted">Envoyé le {formatDate(d.created_at)}</span>
            </li>
          ))}
        </ul>
      )}

      {status === "pending" && !resend && (
        <button type="button" className="btn-ghost" onClick={() => setResend(true)}>Remplacer mes documents</button>
      )}

      {showForm && (
        <form onSubmit={submit} className="space-y-4" noValidate>
          <div className="grid gap-4 lg:grid-cols-3">
            <Dropzone id="kyc-front" title="Recto de la pièce" hint={`JPG, PNG ou WebP · ${MAX_MB} Mo max`} accept={IMAGE_ACCEPT} file={files.id_front} onFile={pick("id_front")} />
            <Dropzone id="kyc-back" title="Verso de la pièce" hint={`JPG, PNG ou WebP · ${MAX_MB} Mo max`} accept={IMAGE_ACCEPT} file={files.id_back} onFile={pick("id_back")} />
            <Dropzone id="kyc-selfie" title="Selfie avec la pièce" hint="Visage et pièce bien lisibles" accept={IMAGE_ACCEPT} file={files.selfie} onFile={pick("selfie")} />
          </div>
          <p className="text-xs text-muted">Carte d&apos;identité, passeport ou permis en cours de validité. Vos documents sont stockés de façon privée et ne servent qu&apos;à la vérification.</p>
          {error && <Alert>{error}</Alert>}
          <div className="flex gap-2">
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? <Spinner className="h-4 w-4" /> : "Envoyer pour vérification"}
            </button>
            {resend && <button type="button" className="btn-ghost" onClick={() => setResend(false)}>Annuler</button>}
          </div>
        </form>
      )}
    </div>
  );
}

export default function Profile() {
  useDocumentTitle("Profil");
  const { user, setUser } = useAuth();
  if (!user) return null;
  return (
    <div className="max-w-5xl">
      <PageHeader title="Profil & KYC" subtitle="Vos informations, le compte qui reçoit vos versements et la vérification de votre identité." />
      <div className="border-t border-line">
        <Section title="Vérification d'identité" text="Obligatoire pour recevoir vos versements.">
          <KycBlock user={user} onSaved={setUser} />
        </Section>
        <Section title="Informations personnelles" text="Le nom affiché à vos clients sur vos liens de paiement.">
          <IdentityForm user={user} onSaved={setUser} />
        </Section>
        <Section title="Compte de réception" text={`Vos versements sont envoyés en ${user.currency} sur ce numéro Mobile Money.`}>
          <PayoutForm user={user} onSaved={setUser} />
        </Section>
        <Section title="Mot de passe" text="Au moins 8 caractères.">
          <PasswordForm />
        </Section>
      </div>
    </div>
  );
}
