import { parseAnalysis, type FailureAnalysis } from "./ai-analysis.ts";

export interface ModelAdapter {
  readonly model: string;
  infer(redactedLogs: string, fetchImpl?: typeof fetch): Promise<string | null>;
}

export interface AIProvider {
  readonly name: string;
  createAdapter(): ModelAdapter | null;
}

export interface InferenceResult {
  analysis: FailureAnalysis;
  model: string;
  provider: string;
}

/**
 * Provider-neutral inference orchestration.
 * Each adapter receives redacted, untrusted logs and returns raw model text;
 * this service accepts only parsed results whose evidence is verified locally.
 */
export class InferenceService {
  constructor(private readonly providers: AIProvider[]) {}

  async analyze(
    redactedLogs: string,
    fetchImpl: typeof fetch = fetch,
  ): Promise<InferenceResult | null> {
    for (const provider of this.providers) {
      try {
        const adapter = provider.createAdapter();
        if (!adapter) continue;
        const response = await adapter.infer(redactedLogs, fetchImpl);
        if (!response) continue;
        const analysis = parseAnalysis(response, redactedLogs);
        return {
          analysis,
          model: provider.name + ":" + adapter.model,
          provider: provider.name,
        };
      } catch (error) {
        // Do not log prompts, model output, logs, credentials, or response bodies.
        console.warn("AI inference adapter unavailable", {
          provider: provider.name,
          error_name: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }
    return null;
  }
}
