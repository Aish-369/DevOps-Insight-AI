import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = await readFile(
  path.resolve(here, "../src/lib/teamChatMessages.ts"),
  "utf8",
);
const js = ts.transpile(source, {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ES2022,
});
const { TEAM_CHAT_HISTORY_LIMIT, toChronologicalMessages, mergeRecentMessages } =
  await import(`data:text/javascript;base64,${Buffer.from(js).toString("base64")}`);

const messages = Array.from({ length: 125 }, (_, index) => ({
  id: String(index + 1).padStart(3, "0"),
  created_at: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
}));
const newestFirst = [...messages].reverse().slice(0, TEAM_CHAT_HISTORY_LIMIT);
const chronological = toChronologicalMessages(newestFirst);

assert.equal(TEAM_CHAT_HISTORY_LIMIT, 100);
assert.equal(chronological.length, 100);
assert.equal(chronological[0].id, "026");
assert.equal(chronological.at(-1).id, "125");
assert.deepEqual(
  chronological.map((message) => message.id),
  messages.slice(-100).map((message) => message.id),
);

const updated = mergeRecentMessages(chronological, {
  ...chronological[50],
  body: "updated",
});
assert.equal(updated.length, 100);
assert.equal(updated.filter((message) => message.id === "076").length, 1);
assert.equal(updated.find((message) => message.id === "076").body, "updated");

const newest = mergeRecentMessages(chronological, {
  id: "126",
  created_at: new Date(Date.UTC(2026, 0, 1, 0, 125)).toISOString(),
});
assert.equal(newest.length, 100);
assert.equal(newest.at(-1).id, "126");
assert.equal(newest[0].id, "027");

console.log("Team chat message-window tests passed (11 assertions).");
