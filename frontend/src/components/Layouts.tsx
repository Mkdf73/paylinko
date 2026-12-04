import { ArrowLeftRight, CircleHelp, CreditCard, House, IdCard, Link2, LogOut, Menu, PanelLeft, UserRound, Users, X } from "lucide-react";
import { useEffect, useState, type ComponentType } from "react";
import { Link, NavLink, Navigate, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "@/lib/auth";
import type { Role } from "@/lib/types";
import { Breadcrumbs, Logo, PageLoader } from "./ui";

export function PublicHeader() {
  const { user } = useAuth();
  return (
    <header className="sticky top-0 z-30 border-b border-line bg-surface-card/95 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link to="/" aria-label="PayLinko, accueil">
          <Logo />
        </Link>
        <nav className="flex items-center gap-2" aria-label="Navigation principale">
          {user ? (
            <Link to={user.role === "admin" ? "/admin" : "/vendeur"} className="btn-primary">
              Mon espace
            </Link>
          ) : (
            <>
              <Link to="/connexion" className="btn hidden hover:bg-surface sm:inline-flex">
                Se connecter
              </Link>
              <Link to="/inscription" className="btn-primary">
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

type NavItem = { to: string; label: string; icon?: ComponentType<{ className?: string }>; end?: boolean; children?: NavItem[] };

const SELLER_NAV: NavItem[] = [
  {
    to: "/vendeur",
    label: "Général",
    icon: House,
    end: true,
    children: [
      { to: "/vendeur/ventes", label: "Transactions", icon: ArrowLeftRight },
      { to: "/vendeur/produits", label: "Liens", icon: Link2 },
    ],
  },
  { to: "/vendeur/versements", label: "Versements", icon: CreditCard },
  { to: "/vendeur/profil", label: "Profil & KYC", icon: UserRound },
  { to: "/vendeur/faq", label: "FAQ", icon: CircleHelp },
];
const ADMIN_NAV: NavItem[] = [
  {
    to: "/admin",
    label: "Vue d'ensemble",
    icon: House,
    end: true,
    children: [{ to: "/admin/transactions", label: "Transactions", icon: ArrowLeftRight }],
  },
  { to: "/admin/kyc", label: "Vérifications KYC", icon: IdCard },
  { to: "/admin/versements", label: "Versements", icon: CreditCard },
  { to: "/admin/vendeurs", label: "Vendeurs", icon: Users },
];

/** Libellés du fil d'Ariane selon l'adresse. */
const CRUMBS: Record<string, string> = {
  "/vendeur/ventes": "Transactions",
  "/vendeur/produits": "Liens de paiement",
  "/vendeur/versements": "Versements",
  "/vendeur/profil": "Profil",
  "/vendeur/faq": "FAQ",
  "/admin/transactions": "Transactions",
  "/admin/kyc": "Vérifications KYC",
  "/admin/versements": "Versements",
  "/admin/vendeurs": "Vendeurs",
};

function crumbsFor(path: string, admin: boolean) {
  const items: { label: string; to?: string }[] = [admin ? { label: "Administration", to: "/admin" } : { label: "Tableau de bord", to: "/vendeur" }];
  const key = Object.keys(CRUMBS).find((k) => path.startsWith(k));
  if (key) items.push({ label: CRUMBS[key], to: key });
  return items;
}

function SideLink({ item, sub = false, onNavigate }: { item: NavItem; sub?: boolean; onNavigate?: () => void }) {
  const Icon = item.icon;
  return (
    <NavLink
      to={item.to}
      end={item.end}
      onClick={onNavigate}
      className={({ isActive }) =>
        `flex min-h-[40px] items-center gap-3 rounded-ctl px-3 text-[15px] transition ${sub ? "ml-7 pl-3" : ""} ${
          isActive ? (sub ? "font-semibold text-ink" : "font-semibold text-brand") : "text-ink/85 hover:bg-black/[0.04]"
        }`
      }
    >
      {!sub && Icon && <Icon className="h-[18px] w-[18px]" aria-hidden="true" />}
      {item.label}
    </NavLink>
  );
}

function UserBlock({ onLogout }: { onLogout: () => void }) {
  const { user } = useAuth();
  const initial = (user?.full_name || user?.email || "?").trim()[0]?.toUpperCase();
  return (
    <div className="flex items-center gap-2.5 rounded-ctl px-2 py-2">
      <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-soft text-sm font-semibold">
        {initial}
        <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-surface bg-brand" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold">{user?.full_name}</p>
        <p className="truncate text-xs text-muted">{user?.email}</p>
      </div>
      <button type="button" onClick={onLogout} className="flex min-h-touch min-w-touch items-center justify-center rounded-ctl text-muted hover:bg-black/[0.04] hover:text-ink" aria-label="Se déconnecter" title="Se déconnecter">
        <LogOut className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}

export function AppShell({ admin = false }: { admin?: boolean }) {
  const { logout } = useAuth();
  const loc = useLocation();
  const nav = admin ? ADMIN_NAV : SELLER_NAV;
  const [collapsed, setCollapsed] = useState(false);
  const [drawer, setDrawer] = useState(false);
  useEffect(() => setDrawer(false), [loc.pathname]);
  useEffect(() => {
    if (!drawer) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDrawer(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer]);

  return (
    <div className="min-h-screen bg-surface-card lg:flex">
      {/* Barre latérale (ordinateur) */}
      {!collapsed && (
        <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-line bg-surface px-3 py-4 lg:flex">
          <Link to={admin ? "/admin" : "/vendeur"} className="mb-6 block px-3" aria-label="PayLinko">
            <Logo />
          </Link>
          <nav className="flex-1 space-y-1" aria-label="Menu">
            {nav.map((n) => (
              <div key={n.to} className="space-y-0.5">
                <SideLink item={n} />
                {n.children?.map((c) => <SideLink key={c.to} item={c} sub />)}
              </div>
            ))}
          </nav>
          <UserBlock onLogout={logout} />
        </aside>
      )}

      <div className="min-w-0 flex-1">
        {/* Barre du haut : bouton du menu + fil d'Ariane */}
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-line bg-surface-card/95 px-4 backdrop-blur sm:px-6">
          <button type="button" onClick={() => setCollapsed((c) => !c)} className="hidden h-9 w-9 items-center justify-center rounded-ctl border border-line text-ink hover:bg-surface lg:flex" aria-label={collapsed ? "Afficher le menu" : "Masquer le menu"}>
            <PanelLeft className="h-4 w-4" aria-hidden="true" />
          </button>
          <Link to={admin ? "/admin" : "/vendeur"} className="lg:hidden" aria-label="PayLinko">
            <Logo />
          </Link>
          <span className="hidden h-5 w-px bg-line lg:block" aria-hidden="true" />
          <div className="hidden min-w-0 flex-1 lg:block">
            <Breadcrumbs items={crumbsFor(loc.pathname, admin)} />
          </div>
          <button type="button" onClick={() => setDrawer(true)} className="ml-auto flex h-10 w-11 items-center justify-center rounded-ctl border-2 border-ink/80 text-ink lg:hidden" aria-label="Ouvrir le menu" aria-expanded={drawer}>
            <Menu className="h-5 w-5" aria-hidden="true" />
          </button>
        </header>

        <main className="mx-auto w-full max-w-[1240px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
      </div>

      {/* Menu mobile (tiroir), comme la capture « MENU » */}
      {drawer && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="absolute inset-0 bg-black/40" onClick={() => setDrawer(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[82%] max-w-xs flex-col bg-surface-card px-4 pb-4 pt-4 shadow-2xl">
            <div className="mb-6 flex items-center justify-between">
              <Logo />
              <button type="button" onClick={() => setDrawer(false)} className="flex min-h-touch min-w-touch items-center justify-center rounded-full hover:bg-surface" aria-label="Fermer le menu">
                <X className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>
            <p className="mb-2 px-1 text-xs font-medium uppercase text-muted">Menu</p>
            <nav className="flex-1 space-y-0.5" aria-label="Menu mobile">
              {nav.flatMap((n) => [n, ...(n.children ?? [])]).map((n) => {
                const Icon = n.icon ?? House;
                return (
                  <NavLink
                    key={n.to}
                    to={n.to}
                    end={n.end}
                    className={({ isActive }) => `flex min-h-touch items-center gap-3 rounded-ctl px-1 text-[15px] ${isActive ? "font-medium text-accent" : "text-ink"}`}
                  >
                    <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                    {n.to === "/vendeur" ? "Tableau de bord" : n.to === "/vendeur/ventes" ? "Mes transactions" : n.to === "/vendeur/produits" ? "Mes liens de paiement" : n.label}
                  </NavLink>
                );
              })}
              <button type="button" onClick={logout} className="flex min-h-touch w-full items-center gap-3 rounded-ctl px-1 text-[15px] text-ink">
                <LogOut className="h-[18px] w-[18px]" aria-hidden="true" /> Se déconnecter
              </button>
            </nav>
            <div className="border-t border-line pt-3">
              <UserBlock onLogout={logout} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}


