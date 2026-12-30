import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { api, setUnauthorizedHandler } from "../api/client";
import type { User } from "../api/types";

export type AuthStatus = "loading" | "anonymous" | "authenticated" | "error";

type AuthValue = {
  status: AuthStatus;
  user: User | null;
  errorMessage: string | null;
  setUser: (user: User | null) => void;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUserState] = useState<User | null>(null);
  const [status, setStatus] = useState<AuthStatus>("loading");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const setUser = useCallback((next: User | null) => {
    setUserState(next);
    setStatus(next ? "authenticated" : "anonymous");
    setErrorMessage(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me.get({ skipAuthRedirect: true });
      setUser(me);
    } catch (error) {
      const unauthenticated = (error as { status?: number }).status === 401;
      if (unauthenticated) {
        setUser(null);
      } else {
        setUserState(null);
        setStatus("error");
        setErrorMessage(error instanceof Error ? error.message : "Could not reach the server.");
      }
    }
  }, [setUser]);

  // Any 401 from the API drops the session; RequireAuth then redirects to /login.
  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    return () => setUnauthorizedHandler(null);
  }, [setUser]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } finally {
      setUser(null);
    }
  }, [setUser]);

  const value = useMemo<AuthValue>(
    () => ({ status, user, errorMessage, setUser, refresh, logout }),
    [status, user, errorMessage, setUser, refresh, logout]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error("useAuth must be used inside AuthProvider");
  return value;
}
