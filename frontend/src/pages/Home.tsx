import { ArrowRight, BookOpen, Check, FileArchive, GraduationCap, LayoutTemplate, Link2, ShieldCheck, Smartphone, Zap } from "lucide-react";
import { Link } from "react-router-dom";
import { PublicHeader } from "@/components/Layouts";
import { Logo } from "@/components/ui";
import { useCountries, useDocumentTitle } from "@/lib/hooks";

const STEPS = [
  { title: "Ajoutez votre produit", text: "Un ebook, une formation, un template : nom, prix, image et fichier. Deux minutes." },
  { title: "Partagez votre lien", text: "WhatsApp, TikTok, Instagram, Facebook : une page produit prête à vendre." },
  { title: "Encaissez instantanément", text: "Le client paie avec son Mobile Money, vous recevez 90 % sur votre numéro tout de suite." },
];

const KINDS = [
  { icon: BookOpen, label: "Ebooks & guides" },
  { icon: GraduationCap, label: "Formations vidéo" },
  { icon: LayoutTemplate, label: "Templates & presets" },
  { icon: FileArchive, label: "Fichiers & packs" },
];

export default function Home() {
  useDocumentTitle("");
  const { countries } = useCountries();
  const operatorCount = new Set(countries.flatMap((c) => c.operators.map((o) => o.name))).size;

  return (
    <div className="bg-surface">
      <PublicHeader />

      <section className="relative overflow-hidden border-b border-line bg-surface-card text-ink">
        
        <div className="relative mx-auto grid max-w-6xl items-center gap-12 px-4 py-14 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:py-24">
          <div>
            <p className="inline-flex items-center gap-2 rounded-full border border-line px-3 py-1 text-xs font-semibold text-brand">
              <Smartphone className="h-3.5 w-3.5" aria-hidden="true" />
              {countries.length ? `${countries.length} pays · ${operatorCount} portefeuilles Mobile Money` : "Paiement Mobile Money"}
            </p>
            <h1 className="mt-5 text-4xl font-semibold leading-[1.05] tracking-tight sm:text-6xl">
              Vendez vos produits digitaux. <span className="text-brand">Soyez payé en Mobile Money.</span>
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted">
              Une page produit, un lien à partager, et l&apos;argent arrive directement sur votre téléphone. Pas de site web, pas de carte bancaire.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/inscription" className="btn-primary h-12 px-6 text-base">
                Créer ma boutique gratuitement <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
              <Link to="/connexion" className="btn-ghost h-12 rounded-full px-6 text-base">
                J&apos;ai déjà un compte
              </Link>
            </div>
            <ul className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm text-muted">
              {["0 abonnement", "10 % par vente, tout compris", "Versement instantané"].map((t) => (
                <li key={t} className="flex items-center gap-1.5">
                  <Check className="h-4 w-4 text-brand" aria-hidden="true" /> {t}
                </li>
              ))}
            </ul>
          </div>

          <div className="mx-auto w-full max-w-sm" aria-hidden="true">
            <div className="rounded-2xl border border-line bg-white p-5 text-ink shadow-[0_20px_50px_-20px_rgba(0,0,0,0.25)]">
              <div className="flex aspect-[4/3] items-end rounded-card bg-gradient-to-br from-[#2A2D2B] to-[#121412] p-4">
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-ink">Ebook · PDF</span>
              </div>
              <p className="mt-4 font-display text-lg font-bold">Lancer son business en ligne</p>
              <p className="tabular font-display text-2xl font-bold">5 000 XAF</p>
              <div className="mt-3 space-y-2">
                <div className="h-11 rounded-ctl border border-line" />
                <div className="h-11 rounded-ctl border border-line" />
                <div className="flex h-12 items-center justify-center rounded-full bg-primary font-medium text-white">Payer</div>
              </div>
            </div>
            <div className="-mt-6 ml-auto w-fit rounded-card border border-brand/20 bg-brand-soft px-4 py-3 text-brand-ink shadow-xl">
              <p className="text-xs font-semibold">Versement reçu</p>
              <p className="tabular font-display text-lg font-bold">+4 500 XAF</p>
            </div>
          </div>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 py-16 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">Ce que vous pouvez vendre</h2>
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          {KINDS.map((k) => (
            <div key={k.label} className="card flex items-center gap-3 p-4">
              <k.icon className="h-6 w-6 shrink-0 text-brand" aria-hidden="true" />
              <span className="text-sm font-semibold">{k.label}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <h2 className="text-3xl font-semibold tracking-tight">Comment ça marche</h2>
        <ol className="mt-6 grid gap-4 md:grid-cols-3">
          {STEPS.map((s, i) => (
            <li key={s.title} className="card p-6">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-line font-display font-bold">{i + 1}</span>
              <p className="mt-4 text-lg font-semibold">{s.title}</p>
              <p className="mt-1 text-sm text-muted">{s.text}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
        <div className="grid gap-4 md:grid-cols-3">
          {[
            { icon: Zap, title: "90 % pour vous, tout de suite", text: "Dès que le paiement est confirmé, votre part part vers votre Mobile Money. Aucune demande de retrait." },
            { icon: ShieldCheck, title: "Fichier protégé", text: "Votre fichier n'est téléchargeable qu'après un paiement confirmé, via un lien personnel qui expire en 24 h." },
            { icon: Link2, title: "Un lien, partout", text: "Une page produit pensée pour le téléphone, prête à partager sur tous vos réseaux." },
          ].map((f) => (
            <div key={f.title} className="card p-6">
              <f.icon className="h-6 w-6 text-brand" aria-hidden="true" />
              <p className="mt-3 font-semibold">{f.title}</p>
              <p className="mt-1 text-sm text-muted">{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      {countries.length > 0 && (
        <section className="border-y border-line bg-surface py-10">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2 className="text-xl font-bold">Vos clients paient depuis</h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {countries.map((c) => (
                <li key={c.code} className="rounded-full border border-line px-3 py-1.5 text-sm">
                  {c.name} <span className="text-muted">· {c.currency}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      <section className="bg-surface py-16 text-center text-ink">
        <h2 className="mx-auto max-w-2xl px-4 text-3xl font-bold sm:text-4xl">Votre premier produit en ligne aujourd&apos;hui.</h2>
        <Link to="/inscription" className="btn-primary mt-8 h-12 px-6 text-base">
          Commencer maintenant <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </section>

      <footer className="py-8">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-3 px-4 text-sm text-muted sm:flex-row sm:px-6">
          <Logo />
          <p>© {new Date().getFullYear()} PayLinko · Paiements en mode test</p>
        </div>
      </footer>
    </div>
  );
}
