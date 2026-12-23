import { createContext, useContext } from "react";
import type { Session } from "@supabase/supabase-js";

export type AuthState = {
  session: Session | null;
  setSession: (session: Session | null) => void;
  authenticated: boolean;
  loading: boolean;
};

export const AuthContext = createContext<AuthState | null>(null);

export function useAuthState(): AuthState {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuthState must be used within AuthProvider.");
  }
  return context;
}
