import { ChevronDown } from "lucide-react";
import { PageHeader } from "@/components/ui";
import { useDocumentTitle } from "@/lib/hooks";

const QA = [
  { q: "Combien coûte PayLinko ?", a: "L'inscription est gratuite et il n'y a pas d'abonnement. PayLinko prend 10 % de chaque vente réussie ; vous recevez 90 %. La commission est arrondie à l'unité supérieure (ex. 1 999 XAF : 200 XAF de commission, 1 799 XAF pour vous)." },
  { q: "Quand est-ce que je reçois mon argent ?", a: "Immédiatement : dès que l'opérateur confirme le paiement du client, votre part est envoyée sur votre numéro Mobile Money. Vous n'avez aucune demande de retrait à faire." },
  { q: "Pourquoi mes versements sont « en attente » ?", a: "Pour protéger vos clients et votre compte, nous vérifions l'identité de chaque vendeur. Tant que votre pièce d'identité n'est pas validée, vos versements sont mis de côté ; ils partent automatiquement après la validation." },
  { q: "Que se passe-t-il si un versement échoue ?", a: "Nous réessayons automatiquement 3 fois. Si l'opérateur refuse encore, notre équipe est alertée et relance le versement. Vérifiez que votre numéro de réception est correct dans votre profil." },
  { q: "Quels fichiers puis-je vendre ?", a: "Ebooks (PDF, EPUB), formations (MP4), audio (MP3), templates et packs (ZIP, DOCX, XLSX, PPTX…), jusqu'à 100 Mo par fichier." },
  { q: "Comment mon client reçoit-il le fichier ?", a: "Après la confirmation du paiement, il le télécharge directement sur la page de confirmation et reçoit aussi le lien par email. Le lien est personnel et expire au bout de 24 h ; il peut en demander un nouveau depuis son reçu." },
  { q: "Depuis quels pays mes clients peuvent-ils payer ?", a: "Depuis tous les pays couverts dont la devise est celle de votre compte (ex. un vendeur en XAF est payé depuis le Cameroun, le Gabon, le Congo…). Il n'y a pas de conversion de devise." },
];

export default function Faq() {
  useDocumentTitle("FAQ");
  return (
    <div className="max-w-3xl">
      <PageHeader title="FAQ et guide" subtitle="Les réponses aux questions les plus fréquentes des vendeurs." />
      <div className="divide-y divide-line border-y border-line">
        {QA.map((x) => (
          <details key={x.q} className="group py-1">
            <summary className="flex min-h-touch cursor-pointer list-none items-center justify-between gap-4 py-3 font-medium">
              {x.q}
              <ChevronDown className="h-4 w-4 shrink-0 transition group-open:rotate-180" aria-hidden="true" />
            </summary>
            <p className="pb-4 text-[15px] leading-relaxed text-ink/80">{x.a}</p>
          </details>
        ))}
      </div>
    </div>
  );
}
