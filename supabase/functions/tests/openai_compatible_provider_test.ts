import { assertEquals } from "@std/assert";
import { isAllowedOpenAICompatibleEndpoint } from "../_shared/openai-compatible-provider.ts";

Deno.test("self-hosted inference requires HTTPS and an exact public hostname allowlist", () => {
  assertEquals(
    isAllowedOpenAICompatibleEndpoint(
      "https://ollama.example.test/v1",
      "ollama.example.test",
    ),
    true,
  );
  assertEquals(
    isAllowedOpenAICompatibleEndpoint(
      "https://ollama.example.test/v1",
      "other.example.test",
    ),
    false,
  );
  assertEquals(
    isAllowedOpenAICompatibleEndpoint(
      "http://ollama.example.test:11434/v1",
      "ollama.example.test",
    ),
    false,
  );
  assertEquals(
    isAllowedOpenAICompatibleEndpoint(
      "http://127.0.0.1:11434/v1",
      "127.0.0.1",
    ),
    false,
  );
  assertEquals(
    isAllowedOpenAICompatibleEndpoint(
      "https://user:password@ollama.example.test/v1",
      "ollama.example.test",
    ),
    false,
  );
  assertEquals(
    isAllowedOpenAICompatibleEndpoint(
      "https://ollama.example.test/v1?token=secret",
      "ollama.example.test",
    ),
    false,
  );
});
