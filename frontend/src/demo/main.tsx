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
    <div className="border-b border-ink/10 bg-acid text-acid-ink">
      <div className="mx-auto flex max-w-6xl items-start gap-3 px-4 py-2 text-sm">
        <FlaskConical className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        {open ? (
          <p className="min-w-0 flex-1">
            <strong>Aperçu, paiements simulés.</strong> Vendeur de démo : <code className="font-semibold">demo@paylinko.app</code> / <code className="font-semibold">demo1234</code>. Pour payer, un numéro qui finit par <strong>00</strong> est refusé,
            par <strong>99</strong> reste en attente, les autres sont confirmés en 4 s.{" "}
            <a href="#/p/lancer-son-business-en-ligne-a1b2c3" className="font-semibold underline underline-offset-2">Tester un achat</a>
          </p>
        ) : (
          <p className="min-w-0 flex-1 font-semibold">Aperçu, paiements simulés</p>
        )}
        <button type="button" onClick={() => setOpen(!open)} className="-my-1 flex min-h-touch min-w-touch items-center justify-center rounded-ctl hover:bg-ink/10" aria-label={open ? "Réduire l'aide" : "Afficher l'aide"} aria-expanded={open}>
          <X className={`h-4 w-4 transition-transform ${open ? "" : "rotate-45"}`} aria-hidden="true" />
        </button>
      </div>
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
