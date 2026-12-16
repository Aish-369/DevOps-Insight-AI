import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = await readFile(
  path.resolve(here, "../src/lib/incidentEligibility.ts"),
  "utf8",
);
const js = ts.transpile(source, {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ES2022,
});
const { isIncidentChatEligible } = await import(
  `data:text/javascript;base64,${Buffer.from(js).toString("base64")}`
);

assert.equal(isIncidentChatEligible("completed", "failure"), true);
assert.equal(isIncidentChatEligible("completed", "success"), false);
assert.equal(isIncidentChatEligible("completed", "cancelled"), false);
assert.equal(isIncidentChatEligible("completed", "timed_out"), false);
assert.equal(isIncidentChatEligible("in_progress", null), false);
assert.equal(isIncidentChatEligible("queued", null), false);
assert.equal(isIncidentChatEligible(null, "failure"), false);

console.log("Incident chat eligibility tests passed (7 assertions).");
