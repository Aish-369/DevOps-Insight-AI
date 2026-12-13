import { getErrorMessage } from "./errorMessage";

/**
 * Supabase FunctionsHttpError wraps the Edge Function response in `context`.
 * Read its safe JSON message so configuration failures are actionable in the UI.
 */
export async function getSupabaseFunctionErrorMessage(
  error: unknown,
  fallback: string,
): Promise<string> {
  if (typeof error === "object" && error !== null && "context" in error) {
    const context = (error as { context?: unknown }).context;
    if (context instanceof Response) {
      try {
        const body: unknown = await context.clone().json();
        if (
          typeof body === "object" &&
          body !== null &&
          "message" in body &&
          typeof body.message === "string" &&
          body.message.trim()
        ) {
          return body.message.trim();
        }
      } catch {
        // Fall through to the generic safe error message.
      }
    }
  }

  return getErrorMessage(error, fallback);
}
