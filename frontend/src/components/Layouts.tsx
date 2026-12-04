import { BarChart3, LayoutDashboard, LogOut, Package, Shield, UserRound, Wallet } from "lucide-react";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import type { Role } from "@/lib/types";
import { Logo, PageLoader } from "./ui";

export function PublicHeader() {
  const { user } = useAuth();
  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-ink/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link to="/" aria-label="PayLinko, accueil">
          <Logo light />
        </Link>
        <nav className="flex items-center gap-2" aria-label="Navigation principale">
          {user ? (
            <Link to={user.role === "admin" ? "/admin" : "/vendeur"} className="btn-acid">
              Mon espace
            </Link>
          ) : (
            <>
              <Link to="/connexion" className="btn hidden text-white hover:bg-white/10 sm:inline-flex">
                Se connecter
              </Link>
              <Link to="/inscription" className="btn-acid">
                Commencer
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}

export function RequireRole({ role }: { role: Role }) {
  const { user, loading } = useAuth();
  const loc = useLocation();
  if (loading) return <PageLoader />;
  if (!user) return <Navigate to={`/connexion?suite=${encodeURIComponent(loc.pathname)}`} replace />;
  if (user.role !== role) return <Navigate to={user.role === "admin" ? "/admin" : "/vendeur"} replace />;
  return <Outlet />;
}

const SELLER_NAV = [
  { to: "/vendeur", label: "Tableau de bord", short: "Accueil", icon: LayoutDashboard, end: true },
  { to: "/vendeur/produits", label: "Mes produits", short: "Produits", icon: Package },
  { to: "/vendeur/ventes", label: "Mes ventes", short: "Ventes", icon: BarChart3 },
  { to: "/vendeur/versements", label: "Versements", short: "Versements", icon: Wallet },
  { to: "/vendeur/profil", label: "Profil & KYC", short: "Profil", icon: UserRound },
];

export function AppShell({ admin = false }: { admin?: boolean }) {
  const { user, logout } = useAuth();
  const nav = admin ? [{ to: "/admin", label: "Administration", short: "Admin", icon: Shield, end: true }] : SELLER_NAV;
  return (
    <div className="min-h-screen lg:flex">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col justify-between bg-ink px-4 py-6 text-white lg:flex">
        <div>
          <Link to={admin ? "/admin" : "/vendeur"} className="mb-10 block px-2" aria-label="PayLinko">
            <Logo light />
          </Link>
          <nav className="space-y-1" aria-label="Menu">
            {nav.map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                end={n.end}
                className={({ isActive }) =>
                  `flex min-h-touch items-center gap-3 rounded-ctl px-3 text-[15px] transition ${isActive ? "bg-acid font-semibold text-acid-ink" : "text-white/75 hover:bg-white/10 hover:text-white"}`
                }
              >
                <n.icon className="h-5 w-5" aria-hidden="true" />
                {n.label}
              </NavLink>
            ))}
          </nav>
        </div>
        <div className="rounded-card bg-white/5 p-3">
          <p className="truncate text-sm font-semibold">{user?.full_name}</p>
          <p className="truncate text-xs text-white/60">{user?.email}</p>
          <button type="button" onClick={logout} className="btn mt-3 w-full justify-start px-2 text-white/80 hover:bg-white/10">
            <LogOut className="h-4 w-4" aria-hidden="true" /> Se déconnecter
          </button>
        </div>
      </aside>

      <div className="min-w-0 flex-1 pb-24 lg:pb-0">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-surface-card/95 px-4 backdrop-blur lg:hidden">
          <Link to={admin ? "/admin" : "/vendeur"} aria-label="PayLinko">
            <Logo />
          </Link>
          <button type="button" onClick={logout} className="btn-ghost px-3" aria-label="Se déconnecter">
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </header>
        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-10 lg:py-10">
          <Outlet />
        </main>
      </div>

      {nav.length > 1 && (
        <nav className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Menu mobile">
          {nav.map((n) => (
            <NavLink
              key={n.to}
              to={n.to}
              end={n.end}
              className={({ isActive }) => `flex min-h-[56px] flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${isActive ? "text-primary" : "text-muted"}`}
            >
              <n.icon className="h-5 w-5" aria-hidden="true" />
              {n.short}
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
