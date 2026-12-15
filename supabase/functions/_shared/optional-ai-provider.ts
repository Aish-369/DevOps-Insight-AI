import { InferenceService } from "./ai-inference.ts";
import { CloudflareWorkersAIProvider } from "./cloudflare-workers-ai.ts";
import { OpenAICompatibleProvider } from "./openai-compatible-provider.ts";

/**
 * Optional inference adapters. A self-hosted OpenAI-compatible endpoint is
 * preferred; Cloudflare Workers AI is an optional free-allocation fallback.
 * If no provider is configured or inference fails, deterministic rules remain
 * the reliable fallback. No provider credentials are exposed to the browser.
 */
export async function analyzeWithOptionalProvider(
  redactedLogs: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ analysis: import("./ai-analysis.ts").FailureAnalysis; model: string } | null> {
  const result = await new InferenceService([
    new OpenAICompatibleProvider(),
    new CloudflareWorkersAIProvider(),
  ]).analyze(redactedLogs, fetchImpl);

  return result
    ? { analysis: result.analysis, model: result.model }
    : null;
}
