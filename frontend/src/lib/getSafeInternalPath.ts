const ALLOWED_AUTH_DESTINATIONS = new Set([
  "/dashboard",
  "/repositories",
  "/pipelines",
  "/activity",
  "/teams",
  "/team-chat",
  "/settings/account",
  "/reset-password",
  "/accept-invitation",
  "/integrations",
  "/integrations/github/callback",
  "/settings/alerts",
  "/workflow-runs",
]);

function isAllowedAuthDestination(pathname: string): boolean {
  if (ALLOWED_AUTH_DESTINATIONS.has(pathname)) return true;
  // Incident chat routes contain two opaque path segments: team ID and run ID.
  // Keep the route shape constrained instead of accepting arbitrary paths.
  return /^\/incident-chat\/[^/]+\/[^/]+$/.test(pathname);
}

/**
 * Accept only known same-origin application routes for post-auth navigation.
 * This prevents an untrusted query parameter from becoming an open redirect.
 */
export function getSafeInternalPath(
  candidate: string | null | undefined,
  origin: string,
  fallback = "/dashboard",
): string {
  if (!candidate || !candidate.startsWith("/") || candidate.startsWith("//") || candidate.includes("\\\\")) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate, origin);
    if (parsed.origin !== origin || !isAllowedAuthDestination(parsed.pathname)) {
      return fallback;
    }
    return parsed.pathname + parsed.search + parsed.hash;
  } catch {
    return fallback;
  }
}
