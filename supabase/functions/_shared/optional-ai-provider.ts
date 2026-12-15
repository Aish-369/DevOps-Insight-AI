import { InferenceService } from "./ai-inference.ts";
import { CloudflareWorkersAIProvider } from "./cloudflare-workers-ai.ts";

/**
 * Optional free-allocation Cloudflare Workers AI provider.
 * Missing configuration, quota exhaustion, invalid output or provider outages
 * return null so deterministic diagnostics remain the reliable fallback.
 */
export async function analyzeWithOptionalProvider(
  redactedLogs: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ analysis: import("./ai-analysis.ts").FailureAnalysis; model: string } | null> {
  const result = await new InferenceService([
    new CloudflareWorkersAIProvider(),
  ]).analyze(redactedLogs, fetchImpl);

  return result
    ? { analysis: result.analysis, model: result.model }
    : null;
}
