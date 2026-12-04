import { Download, FlaskConical, X } from "lucide-react";
import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router-dom";
import App from "@/App";
import { AuthProvider } from "@/lib/auth";
import { formatMoney, formatSize } from "@/lib/money";
import { installDemoServer, lastPayout, resolveDownload } from "./server";
import "@/index.css";

installDemoServer();

function DemoBar() {
  const [open, setOpen] = useState(true);
  return (
    <div className="fixed bottom-4 right-4 z-40 max-w-[min(360px,calc(100vw-32px))]" style={{ marginBottom: "env(safe-area-inset-bottom)" }}>
      {open ? (
        <div className="rounded-card border border-brand/25 bg-brand-soft p-4 text-sm text-brand-ink shadow-xl">
          <div className="flex items-start gap-2">
            <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="min-w-0 flex-1">
              <strong>Aperçu, paiements simulés.</strong> Vendeur : <code className="font-semibold">demo@paylinko.app</code> / <code className="font-semibold">demo1234</code>. Admin : <code className="font-semibold">admin@paylinko.app</code> / <code className="font-semibold">admin1234</code>. Numéro qui finit par <strong>00</strong> : refusé ; par <strong>99</strong> : reste en
              attente ; sinon confirmé en 4 s.{" "}
              <a href="#/p/lancer-son-business-en-ligne-a1b2c3" className="font-semibold underline underline-offset-2">Tester un achat</a>
            </p>
            <button type="button" onClick={() => setOpen(false)} className="-m-2 flex min-h-touch min-w-touch shrink-0 items-center justify-center rounded-full hover:bg-black/5" aria-label="Masquer l'aide">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setOpen(true)} className="flex min-h-touch items-center gap-2 rounded-full border border-brand/25 bg-brand-soft px-4 text-sm font-semibold text-brand-ink shadow-xl">
          <FlaskConical className="h-4 w-4" aria-hidden="true" /> Aide de l&apos;aperçu
        </button>
      )}
    </div>
  );
}

/** Le bac à sable de l'aperçu bloque les téléchargements : on montre ce que le client reçoit. */
function DownloadSheet() {
  const [file, setFile] = useState<{ name: string; size: number | null } | null>(null);
  const [payout, setPayout] = useState<ReturnType<typeof lastPayout>>(null);
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest("a");
      const href = a?.getAttribute("href") ?? "";
      if (!href.startsWith("/api/download/")) return;
      e.preventDefault();
      setFile(resolveDownload(href));
      setPayout(lastPayout());
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);
  if (!file) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/50 p-4 sm:items-center" role="dialog" aria-modal="true" aria-labelledby="dl-title" onClick={() => setFile(null)}>
      <div className="card w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ok-bg text-ok-fg">
          <Download className="h-6 w-6" aria-hidden="true" />
        </span>
        <h2 id="dl-title" className="mt-3 text-lg font-bold">Fichier délivré</h2>
        <p className="mt-1 text-sm text-muted">
          <strong className="text-ink">{file.name}</strong> {file.size ? `· ${formatSize(file.size)}` : ""} part vers l&apos;appareil du client. Dans l&apos;aperçu, le téléchargement réel est bloqué par le navigateur.
        </p>
        {payout && (
          <dl className="mt-4 space-y-1.5 rounded-ctl bg-surface p-3 text-sm">
            <div className="flex justify-between"><dt className="text-muted">Payé par le client</dt><dd className="tabular font-semibold">{formatMoney(payout.gross, payout.currency, 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Commission PayLinko (10 %)</dt><dd className="tabular">{formatMoney(payout.commission, payout.currency, 0)}</dd></div>
            <div className="flex justify-between"><dt className="text-muted">Versé au vendeur</dt><dd className="tabular font-semibold text-ok-fg">{formatMoney(payout.net, payout.currency, 0)}</dd></div>
          </dl>
        )}
        <button type="button" className="btn-primary mt-5 w-full" onClick={() => setFile(null)}>Fermer</button>
      </div>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <HashRouter>
      <AuthProvider>
        <DemoBar />
        <App />
        <DownloadSheet />
      </AuthProvider>
    </HashRouter>
  </StrictMode>,
);
