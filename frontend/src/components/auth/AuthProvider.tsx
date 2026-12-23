import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "../../lib/supabase";
import { AuthContext } from "./AuthContext";

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  // An auth event always wins over the one-time snapshot. This prevents a
  // slower getSession() response from overwriting a newer sign-in/sign-out.
  const authEventReceived = useRef(false);

  useEffect(() => {
    let active = true;

    // Subscribe before reading the persisted session so auth changes that
    // happen during initialization cannot be lost.
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      authEventReceived.current = true;
      setSession(nextSession);
      setLoading(false);
    });

    // The INITIAL_SESSION event is the normal initialization path. Keep
    // getSession() as a fallback so protected routes cannot remain stuck in
    // the loading state if that event is delayed or not delivered.
    void supabase.auth.getSession().then(({ data, error }) => {
      if (!active || authEventReceived.current) return;
      setSession(error ? null : data.session);
      setLoading(false);
    }).catch(() => {
      if (!active || authEventReceived.current) return;
      setSession(null);
      setLoading(false);
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  return (
    <AuthContext.Provider value={{ session, setSession, authenticated: Boolean(session), loading }}>
      {children}
    </AuthContext.Provider>
  );
}
