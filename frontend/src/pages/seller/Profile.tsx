import { ShieldCheck } from "lucide-react";
import { PageHeader, StatusBadge } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { useCountries, useDocumentTitle } from "@/lib/hooks";

const KYC_LABEL: Record<string, string> = { approved: "Identité vérifiée", pending: "Vérification en cours", rejected: "Vérification refusée", none: "Non vérifiée" };

/** Profil (lecture). L'envoi des pièces KYC et la modification du compte arrivent en phase 5. */
export default function Profile() {
  useDocumentTitle("Profil");
  const { user } = useAuth();
  const { countries } = useCountries();
  if (!user) return null;
  const country = countries.find((c) => c.code === user.country);
  const operator = country?.operators.find((o) => o.code === user.payout_operator)?.name ?? user.payout_operator;
  const rows: [string, React.ReactNode][] = [
    ["Nom complet", user.full_name],
    ["Email", user.email],
    ["Pays", country?.name ?? user.country],
    ["Devise", user.currency],
    ["Opérateur de réception", operator ?? "—"],
    ["Numéro de réception", user.payout_phone ? `+${user.payout_phone}` : "—"],
    ["Vérification d'identité", <StatusBadge key="k" status={user.kyc_status} label={KYC_LABEL[user.kyc_status]} />],
  ];
  return (
    <div className="max-w-3xl">
      <PageHeader title="Mes informations" subtitle="Votre compte vendeur et le numéro qui reçoit vos versements." />
      <dl className="border-t border-line">
        {rows.map(([k, v]) => (
          <div key={k} className="grid gap-1 border-b border-line py-5 text-sm sm:grid-cols-[240px_1fr]">
            <dt className="font-medium">{k}</dt>
            <dd className="tabular min-w-0 text-ink/85">{v}</dd>
          </div>
        ))}
      </dl>
      {user.kyc_status !== "approved" && (
        <div className="mt-8 flex items-start gap-3 rounded-card border border-line bg-surface p-5">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
          <div>
            <p className="font-medium">Vérification d&apos;identité</p>
            <p className="mt-1 text-sm text-muted">L&apos;envoi de votre pièce d&apos;identité (recto, verso et selfie) sera disponible ici très bientôt. En attendant, vos ventes sont bien enregistrées et vos versements vous attendent.</p>
          </div>
        </div>
      )}
    </div>
  );
}
