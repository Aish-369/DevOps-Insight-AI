import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = await readFile(path.resolve(here, "../src/lib/incidentChatEligibility.ts"), "utf8");
const js = ts.transpile(source, {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ES2022,
});
const { isIncidentChatEligible } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
);

assert.equal(isIncidentChatEligible("completed", "failure"), true);
for (const conclusion of ["success", "cancelled", "timed_out", "action_required", "neutral", "skipped", null]) {
  assert.equal(isIncidentChatEligible("completed", conclusion), false, `completed/${conclusion}`);
}
for (const status of ["queued", "in_progress", "waiting", "requested", null]) {
  assert.equal(isIncidentChatEligible(status, "failure"), false, `${status}/failure`);
}
assert.equal(isIncidentChatEligible(null, null), false);

console.log("Incident chat eligibility tests passed (14 assertions).");
