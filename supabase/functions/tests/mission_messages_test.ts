import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { getAlertMissionCopy } from "../_shared/mission-messages.ts";

Deno.test("failure alert copy is short, useful, and stable per run", () => {
  const first = getAlertMissionCopy("failure", 123);
  assertEquals(first, getAlertMissionCopy("failure", 123));
  assertEquals(typeof first, "string");
  if (first.length > 90) throw new Error("Failure copy should stay short.");
});

Deno.test("recovery alert copy celebrates a successful comeback", () => {
  const message = getAlertMissionCopy("recovered", 124);
  if (!/comeback|Green again|recovered/i.test(message)) {
    throw new Error("Recovery copy should be encouraging.");
  }
});

Deno.test("unknown alert kinds use neutral fallback copy", () => {
  assertEquals(
    getAlertMissionCopy("unknown", 1),
    "Mission update: check the workflow details below.",
  );
});
