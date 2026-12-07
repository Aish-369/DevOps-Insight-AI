const CANONICAL_PRODUCTION_HOST = "dev-ops-insight-ai.vercel.app";

const PRODUCTION_HOST_ALIASES = new Set([
  CANONICAL_PRODUCTION_HOST,
  "dev-ops-insight-ai-aishwarya-pawar-s-projects.vercel.app",
  "dev-ops-insight-ai-git-main-aishwarya-pawar-s-projects.vercel.app",
]);

/**
 * Normalize known Vercel production aliases before the SPA initializes auth.
 * Supabase browser sessions are origin-scoped, so switching hosts after login
 * makes a valid session appear missing on the destination host.
 */
export function getCanonicalProductionRedirectUrl(href: string): string | null {
  let current: URL;
  try {
    current = new URL(href);
  } catch {
    return null;
  }

  if (!PRODUCTION_HOST_ALIASES.has(current.hostname.toLowerCase())) return null;

  if (
    current.hostname.toLowerCase() === CANONICAL_PRODUCTION_HOST &&
    current.protocol === "https:" &&
    current.port === ""
  ) {
    return null;
  }

  current.protocol = "https:";
  current.hostname = CANONICAL_PRODUCTION_HOST;
  current.port = "";
  return current.toString();
}
