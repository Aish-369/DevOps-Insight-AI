import { assertEquals } from "@std/assert";
import {
  InferenceService,
  type AIProvider,
  type ModelAdapter,
} from "../_shared/ai-inference.ts";

function adapter(model: string, response: string | null): ModelAdapter {
  return {
    model,
    infer() {
      return Promise.resolve(response);
    },
  };
}

function provider(
  name: string,
  modelAdapter: ModelAdapter | null,
): AIProvider {
  return {
    name,
    createAdapter() {
      return modelAdapter;
    },
  };
}

const validResponse = JSON.stringify({
  category: "typescript",
  cause: "The compiler reported a type mismatch.",
  fix_steps: ["Inspect the compiler diagnostic."],
  evidence: ["error TS2322: Type mismatch"],
  confidence: "medium",
});

Deno.test("inference service skips unconfigured providers and accepts verified adapter output", async () => {
  const service = new InferenceService([
    provider("not-configured", null),
    provider("local-test-adapter", adapter("fixture-model", validResponse)),
  ]);

  const result = await service.analyze(
    "src/app.ts: error TS2322: Type mismatch",
  );

  assertEquals(result?.provider, "local-test-adapter");
  assertEquals(result?.model, "local-test-adapter:fixture-model");
  assertEquals(result?.analysis.evidence, ["error TS2322: Type mismatch"]);
});

Deno.test("inference service falls back after invalid provider output", async () => {
  const service = new InferenceService([
    provider("invalid-provider", adapter("bad-model", "not json")),
    provider("fallback-provider", adapter("good-model", validResponse)),
  ]);

  const result = await service.analyze(
    "src/app.ts: error TS2322: Type mismatch",
  );

  assertEquals(result?.provider, "fallback-provider");
  assertEquals(result?.model, "fallback-provider:good-model");
});

Deno.test("inference service continues when provider configuration throws", async () => {
  const service = new InferenceService([
    {
      name: "misconfigured-provider",
      createAdapter() {
        throw new Error("private configuration detail");
      },
    },
    provider("fallback-provider", adapter("good-model", validResponse)),
  ]);

  const result = await service.analyze(
    "src/app.ts: error TS2322: Type mismatch",
  );

  assertEquals(result?.provider, "fallback-provider");
});

Deno.test("inference service returns null when every provider is unavailable", async () => {
  const service = new InferenceService([
    provider("first", adapter("first-model", null)),
    provider("second", adapter("second-model", null)),
  ]);

  assertEquals(
    await service.analyze("No verified model analysis is available."),
    null,
  );
});
