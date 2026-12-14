import { assertEquals, assertNotEquals } from "@std/assert";
import { createErrorFingerprint } from "../_shared/troubleshooting-memory.ts";

Deno.test("troubleshooting fingerprint is stable across evidence ordering and whitespace", async () => {
  const first = await createErrorFingerprint(" TypeScript ", [
    "src/app.ts: \u001b[31merror TS2322: Type mismatch\u001b[0m",
    "  Build failed   while compiling  ",
  ]);
  const second = await createErrorFingerprint("typescript", [
    "Build failed while compiling",
    "src/app.ts: error TS2322: Type mismatch",
  ]);
  assertEquals(first, second);
});

Deno.test("troubleshooting fingerprint separates categories", async () => {
  const first = await createErrorFingerprint("typescript", [
    "error TS2322: Type mismatch",
  ]);
  const second = await createErrorFingerprint("python", [
    "error TS2322: Type mismatch",
  ]);
  assertNotEquals(first, second);
});

Deno.test("troubleshooting memory does not fingerprint missing evidence", async () => {
  assertEquals(await createErrorFingerprint("unknown", []), null);
  assertEquals(
    await createErrorFingerprint("unknown", ["short"]),
    null,
  );
});
