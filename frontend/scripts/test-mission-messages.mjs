import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(resolve(root, "src/lib/missionMessages.ts"), "utf8");
const javascript = ts.transpile(source, {
  module: ts.ModuleKind.ESNext,
  target: ts.ScriptTarget.ES2022,
});
const moduleUrl = "data:text/javascript;base64," +
  Buffer.from(javascript).toString("base64");
const { MISSION_MOODS, getWorkflowMissionCopy } = await import(moduleUrl);

assert.equal(MISSION_MOODS.hype.label, "Hype");
assert.equal(MISSION_MOODS.focus.label, "Focus");
assert.equal(MISSION_MOODS.chill.label, "Chill");
assert.ok(MISSION_MOODS.hype.phrases.includes("If a bug hits you, hit back harder."));
assert.match(getWorkflowMissionCopy("completed", "success"), /Clean run/);
assert.match(getWorkflowMissionCopy("completed", "failure"), /hit back harder/);
assert.match(getWorkflowMissionCopy("completed", "cancelled"), /paused/i);
assert.match(getWorkflowMissionCopy("in_progress", null), /Mission in motion/);

console.log("Mission Mode copy checks passed.");
