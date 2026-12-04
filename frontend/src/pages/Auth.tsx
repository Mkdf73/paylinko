import { useMemo, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { Alert, Field, Logo, Spinner } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { useCountries, useDocumentTitle } from "@/lib/hooks";

export default function AuthPage({ mode }: { mode: "login" | "register" }) {
  const isLogin = mode === "login";
  useDocumentTitle(isLogin ? "Connexion" : "Inscription");
  const { login, register } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const { countries } = useCountries();

  const [f, setF] = useState({ full_name: "", email: "", password: "", country: "", payout_operator: "", payout_phone: "" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const country = useMemo(() => countries.find((c) => c.code === f.country), [countries, f.country]);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((p) => ({ ...p, [k]: e.target.value, ...(k === "country" ? { payout_operator: "" } : {}) }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    if (!isLogin && f.password.length < 8) return setError("Le mot de passe doit contenir au moins 8 caractères.");
    setBusy(true);
    try {
      const user = isLogin ? await login(f.email, f.password) : await register(f);
      const next = params.get("suite");
      navigate(next && next.startsWith("/") ? next : user.role === "admin" ? "/admin" : "/vendeur", { replace: true });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="flex flex-col px-4 py-8 sm:px-10">
        <Link to="/" aria-label="PayLinko, accueil" className="w-fit">
          <Logo />
        </Link>
        <div className="mx-auto my-auto w-full max-w-md py-10">
          <h1 className="text-3xl font-bold">{isLogin ? "Bon retour" : "Créez votre compte vendeur"}</h1>
          <p className="mt-2 text-muted">{isLogin ? "Connectez-vous pour suivre vos ventes et vos versements." : "Gratuit. Vous ne payez que 10 % quand vous vendez."}</p>

          <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            {!isLogin && (
              <Field label="Nom complet">
                {(id) => <input id={id} className="field" autoComplete="name" required value={f.full_name} onChange={set("full_name")} />}
              </Field>
            )}
            <Field label="Email">
              {(id) => <input id={id} type="email" className="field" autoComplete="email" required value={f.email} onChange={set("email")} />}
            </Field>
            <Field label="Mot de passe" hint={!isLogin ? "8 caractères minimum." : undefined}>
              {(id) => <input id={id} type="password" className="field" autoComplete={isLogin ? "current-password" : "new-password"} required value={f.password} onChange={set("password")} />}
            </Field>

            {!isLogin && (
              <fieldset className="space-y-4 rounded-card border border-line p-4">
                <legend className="px-1 text-sm font-semibold">Où recevoir votre argent</legend>
                <Field label="Pays">
                  {(id) => (
                    <select id={id} className="field" required value={f.country} onChange={set("country")}>
                      <option value="">Choisir un pays</option>
                      {countries.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.name} ({c.currency})
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Opérateur Mobile Money">
                  {(id) => (
                    <select id={id} className="field" required disabled={!country} value={f.payout_operator} onChange={set("payout_operator")}>
                      <option value="">{country ? "Choisir un opérateur" : "Choisissez d'abord un pays"}</option>
                      {country?.operators.filter((o) => o.payouts).map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Field>
                <Field label="Numéro Mobile Money" hint="Vos versements arrivent sur ce numéro.">
                  {(id) => (
                    <div className="flex gap-2">
                      <span className="flex min-h-touch items-center rounded-ctl border border-line bg-surface px-3 text-sm text-muted">+{country?.prefix ?? "…"}</span>
                      <input id={id} type="tel" inputMode="tel" className="field" autoComplete="tel-national" required value={f.payout_phone} onChange={set("payout_phone")} />
                    </div>
                  )}
                </Field>
              </fieldset>
            )}

            {error && <Alert>{error}</Alert>}
            <button type="submit" className="btn-primary h-12 w-full text-base" disabled={busy}>
              {busy ? <Spinner /> : isLogin ? "Se connecter" : "Créer mon compte"}
            </button>
          </form>

          <p className="mt-6 text-center text-sm text-muted">
            {isLogin ? "Pas encore de compte ? " : "Déjà inscrit ? "}
            <Link to={isLogin ? "/inscription" : "/connexion"} className="font-semibold text-primary underline-offset-4 hover:underline">
              {isLogin ? "Créer un compte" : "Se connecter"}
            </Link>
          </p>
        </div>
      </div>
      <div className="relative hidden overflow-hidden bg-ink lg:block" aria-hidden="true">
        <div className="absolute -left-20 top-20 h-80 w-80 rounded-full bg-primary/50 blur-3xl" />
        <div className="relative flex h-full flex-col justify-end p-14 text-white">
          <p className="max-w-md font-display text-4xl font-bold leading-tight">
            Chaque vente, <span className="text-acid">90 %</span> sur votre Mobile Money. Tout de suite.
          </p>
        </div>
      </div>
    </div>
  );
}
