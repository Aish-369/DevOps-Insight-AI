import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuthState } from "./AuthProvider";

type ProtectedRouteProps = { children: ReactNode };

export default function ProtectedRoute({ children }: ProtectedRouteProps) {
  const location = useLocation();
  const { loading, authenticated } = useAuthState();

  if (loading) {
    return <div className="p-8" role="status" aria-live="polite">Checking your session…</div>;
  }

  const requestedPath = location.pathname + location.search + location.hash;
  const loginUrl = "/login?next=" + encodeURIComponent(requestedPath);
  return authenticated ? <>{children}</> : <Navigate to={loginUrl} replace />;
}
