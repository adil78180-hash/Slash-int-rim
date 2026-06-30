import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { api, clearToken, loadToken, saveToken, User } from "@/src/api/client";

type AuthCtx = {
  user: User | null;
  loading: boolean;
  commission: number;
  dailyHours: number;
  weeklyHours: number;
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
  refreshCommission: () => Promise<void>;
  setUserLocal: (u: User) => void;
};

const Ctx = createContext<AuthCtx | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [commission, setCommission] = useState<number>(1.7);
  const [dailyHours, setDailyHours] = useState<number>(7);
  const [weeklyHours, setWeeklyHours] = useState<number>(35);

  const refreshCommission = useCallback(async () => {
    try {
      const s = await api<{
        commission_coefficient: number;
        daily_hours?: number;
        weekly_hours?: number;
      }>("/settings", { auth: false });
      if (typeof s.commission_coefficient === "number") setCommission(s.commission_coefficient);
      if (typeof s.daily_hours === "number") setDailyHours(s.daily_hours);
      if (typeof s.weekly_hours === "number") setWeeklyHours(s.weekly_hours);
    } catch {}
  }, []);

  const bootstrap = useCallback(async () => {
    try {
      refreshCommission();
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
  }, [refreshCommission]);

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
    <Ctx.Provider value={{ user, loading, commission, dailyHours, weeklyHours, signIn, signUp, signOut, refresh, refreshCommission, setUserLocal: setUser }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth must be used within AuthProvider");
  return v;
}
