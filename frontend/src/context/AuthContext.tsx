import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, clearToken, loadToken, saveToken, User } from "@/src/api/client";

type AuthCtx = {
  user: User | null;
  loading: boolean;
  signIn: (email: string, password: string) => Promise<User>;
  signUp: (payload: {
    email: string;
    password: string;
    role: "candidate" | "company";
    full_name?: string;
    company_name?: string;
    phone?: string;
    city?: string;
  }) => Promise<User>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  setUserLocal: (u: User) => void;
};

const Ctx = createContext<AuthCtx | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const bootstrap = useCallback(async () => {
    try {
      const t = await loadToken();
      if (!t) {
        setUser(null);
        return;
      }
      const u = await api<User>("/auth/me");
      setUser(u);
    } catch {
      await clearToken();
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  const signIn = async (email: string, password: string) => {
    const res = await api<{ access_token: string; user: User }>("/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    });
    await saveToken(res.access_token);
    setUser(res.user);
    return res.user;
  };

  const signUp: AuthCtx["signUp"] = async (payload) => {
    const res = await api<{ access_token: string; user: User }>("/auth/register", {
      method: "POST",
      body: payload,
      auth: false,
    });
    await saveToken(res.access_token);
    setUser(res.user);
    return res.user;
  };

  const signOut = async () => {
    await clearToken();
    setUser(null);
  };

  const refresh = async () => {
    try {
      const u = await api<User>("/auth/me");
      setUser(u);
    } catch {}
  };

  return (
    <Ctx.Provider value={{ user, loading, signIn, signUp, signOut, refresh, setUserLocal: setUser }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used within AuthProvider");
  return v;
}
