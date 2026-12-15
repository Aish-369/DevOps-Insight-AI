import { assert, assertEquals } from "@std/assert";
import { InferenceService } from "../_shared/ai-inference.ts";
import { OpenAICompatibleProvider } from "../_shared/openai-compatible-provider.ts";

const envKeys = [
  "OPENAI_COMPATIBLE_BASE_URL",
  "OPENAI_COMPATIBLE_MODEL",
  "OPENAI_COMPATIBLE_ALLOWED_HOST",
  "OPENAI_COMPATIBLE_API_KEY",
] as const;

Deno.test("self-hosted adapter requires HTTPS and an exact hostname allowlist", () => {
  const original = envKeys.map((key) => Deno.env.get(key));
  try {
    Deno.env.set("OPENAI_COMPATIBLE_BASE_URL", "http://127.0.0.1:11434/v1");
    Deno.env.set("OPENAI_COMPATIBLE_MODEL", "llama3.2:3b");
    Deno.env.set("OPENAI_COMPATIBLE_ALLOWED_HOST", "127.0.0.1");
    assertEquals(new OpenAICompatibleProvider().createAdapter(), null);

    Deno.env.set(
      "OPENAI_COMPATIBLE_BASE_URL",
      "https://ollama.example.test/v1",
    );
    Deno.env.set("OPENAI_COMPATIBLE_ALLOWED_HOST", "other.example.test");
    assertEquals(new OpenAICompatibleProvider().createAdapter(), null);

    Deno.env.set(
      "OPENAI_COMPATIBLE_ALLOWED_HOST",
      "ollama.example.test",
    );
    assert(new OpenAICompatibleProvider().createAdapter());
  } finally {
    envKeys.forEach((key, index) => {
      const value = original[index];
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    });
  }
});

Deno.test("self-hosted adapter accepts OpenAI-compatible responses without requiring an API key", async () => {
  const original = envKeys.map((key) => Deno.env.get(key));
  try {
    Deno.env.set(
      "OPENAI_COMPATIBLE_BASE_URL",
      "https://ollama.example.test/v1/",
    );
    Deno.env.set("OPENAI_COMPATIBLE_MODEL", "llama3.2:3b");
    Deno.env.set(
      "OPENAI_COMPATIBLE_ALLOWED_HOST",
      "ollama.example.test",
    );
    Deno.env.delete("OPENAI_COMPATIBLE_API_KEY");

    let capturedUrl = "";
    let capturedHeaders: Headers | null = null;
    const service = new InferenceService([
      new OpenAICompatibleProvider(),
    ]);
    const result = await service.analyze(
      "Build failed: error TS2322: Type mismatch",
      (input, init) => {
        capturedUrl = String(input);
        capturedHeaders = new Headers(init?.headers);
        return Promise.resolve(Response.json({
          choices: [{
            message: {
              content: JSON.stringify({
                category: "typescript",
                cause: "The compiler reported a type mismatch.",
                fix_steps: ["Inspect the compiler diagnostic."],
                evidence: ["error TS2322: Type mismatch"],
                confidence: "medium",
              }),
            },
          }],
        }));
      },
    );

    assertEquals(
      capturedUrl,
      "https://ollama.example.test/v1/chat/completions",
    );
    assertEquals(capturedHeaders?.has("authorization"), false);
    assertEquals(result?.provider, "openai-compatible");
    assertEquals(result?.model, "openai-compatible:llama3.2:3b");
    assertEquals(result?.analysis.evidence, ["error TS2322: Type mismatch"]);
  } finally {
    envKeys.forEach((key, index) => {
      const value = original[index];
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    });
  }
});
