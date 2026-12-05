import { assertEquals } from "@std/assert";
import { analyzeWithOptionalProvider } from "../_shared/optional-ai-provider.ts";

Deno.test("optional AI provider is safe, optional, and evidence-verified", async () => {
  const keys = [
    "CLOUDFLARE_ACCOUNT_ID",
    "CLOUDFLARE_API_TOKEN",
    "CLOUDFLARE_AI_MODEL",
  ] as const;
  const original = keys.map((key) => Deno.env.get(key));
  const restore = () =>
    keys.forEach((key, index) => {
      const value = original[index];
      if (value === undefined) Deno.env.delete(key);
      else Deno.env.set(key, value);
    });

  try {
    keys.forEach((key) => Deno.env.delete(key));
    const unconfigured = await analyzeWithOptionalProvider(
      "Build failed",
      () => {
        throw new Error("fetch must not be called");
      },
    );
    assertEquals(unconfigured, null);

    Deno.env.set(keys[0], "0123456789abcdef0123456789abcdef");
    Deno.env.set(keys[1], "test-token");
    Deno.env.set(keys[2], "@cf/test/model");

    const valid = await analyzeWithOptionalProvider(
      "Build failed\nnpm ERR! code ERESOLVE",
      (_input, init) => {
        const body = JSON.parse(String(init?.body));
        assertEquals(body.max_tokens, 700);
        return Promise.resolve(Response.json({
          success: true,
          result: {
            response: JSON.stringify({
              category: "dependency-conflict",
              cause: "npm could not resolve compatible dependency versions.",
              fix_steps: ["Review package version constraints."],
              evidence: ["npm ERR! code ERESOLVE"],
              confidence: "medium",
            }),
          },
        }));
      },
    );
    assertEquals(valid?.analysis.evidence, ["npm ERR! code ERESOLVE"]);
    assertEquals(valid?.analysis.confidence, "medium");
    assertEquals(valid?.model, "cloudflare-workers-ai:@cf/test/model");

    const httpFailure = await analyzeWithOptionalProvider(
      "Build failed",
      () =>
        Promise.resolve(
          new Response("private provider detail", { status: 429 }),
        ),
    );
    assertEquals(httpFailure, null);

    const inventedEvidence = await analyzeWithOptionalProvider(
      "Build failed",
      () =>
        Promise.resolve(Response.json({
          success: true,
          result: {
            response: JSON.stringify({
              category: "database",
              cause: "The database is down.",
              fix_steps: ["Restart production database."],
              evidence: ["Database unavailable at 10:00"],
              confidence: "high",
            }),
          },
        })),
    );
    assertEquals(inventedEvidence?.analysis.category, "unknown");
    assertEquals(inventedEvidence?.analysis.fix_steps, []);
    assertEquals(inventedEvidence?.analysis.confidence, "low");
  } finally {
    restore();
  }
});
