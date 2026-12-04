import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { api, tokens } from "./api";
import type { User } from "./types";

type AuthResponse = { access_token: string; refresh_token: string; user: User };

type Ctx = {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<User>;
  register: (data: Record<string, string>) => Promise<User>;
  logout: () => void;
  refreshUser: () => Promise<void>;
  setUser: (u: User) => void;
};

const AuthCtx = createContext<Ctx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    if (!tokens.access) {
      setUser(null);
      return;
    }
    try {
      setUser(await api<User>("/api/me"));
    } catch {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    refreshUser().finally(() => setLoading(false));
    const onLogout = () => setUser(null);
    window.addEventListener("pl:logout", onLogout);
    return () => window.removeEventListener("pl:logout", onLogout);
  }, [refreshUser]);

  const handle = (r: AuthResponse) => {
    tokens.set(r.access_token, r.refresh_token);
    setUser(r.user);
    return r.user;
  };

  const value: Ctx = {
    user,
    loading,
    login: async (email, password) => handle(await api<AuthResponse>("/api/auth/login", { body: { email, password }, auth: false })),
    register: async (data) => handle(await api<AuthResponse>("/api/auth/register", { body: data, auth: false })),
    logout: () => {
      tokens.clear();
      setUser(null);
    },
    refreshUser,
    setUser,
  };
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}

export function useAuth() {
  const c = useContext(AuthCtx);
  if (!c) throw new Error("AuthProvider manquant");
  return c;
}
