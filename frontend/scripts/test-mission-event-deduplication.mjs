import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = await readFile(
  path.resolve(here, "../src/lib/missionEventDeduplication.ts"),
  "utf8",
);
const javascript = ts.transpile(source, {
  target: ts.ScriptTarget.ES2022,
  module: ts.ModuleKind.ES2022,
});
const moduleUrl = "data:text/javascript;base64," + Buffer.from(javascript).toString("base64");
const { claimMissionEvent, MISSION_EVENT_STORAGE_KEY, MISSION_EVENT_DEDUPE_TTL_MS } =
  await import(moduleUrl);

function createStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
  };
}

const storage = createStorage();
const event = { event_id: "run-42:1:workflow_failed", team_id: "team-a" };
const now = Date.UTC(2026, 11, 26);

assert.equal(MISSION_EVENT_STORAGE_KEY, "devops-insight-seen-mission-events-v1");
assert.equal(MISSION_EVENT_DEDUPE_TTL_MS, 24 * 60 * 60 * 1000);
assert.equal(claimMissionEvent(event, "user-a", storage, now), true, "first delivery is announced");
assert.equal(claimMissionEvent(event, "user-a", storage, now + 1), false, "same delivery is suppressed in memory");
assert.equal(
  JSON.parse(storage.getItem(MISSION_EVENT_STORAGE_KEY)).length,
  1,
  "first delivery is persisted for reload protection",
);

const reloadedStorage = createStorage();
reloadedStorage.setItem(MISSION_EVENT_STORAGE_KEY, storage.getItem(MISSION_EVENT_STORAGE_KEY));
const reloadedModule = await import(moduleUrl + "#after-reload");
assert.equal(reloadedModule.claimMissionEvent(event, "user-b", reloadedStorage, now + 2), true, "another user is not suppressed");
assert.equal(reloadedModule.claimMissionEvent(event, "user-a", reloadedStorage, now + 2), false, "persisted storage suppresses delivery after a module reload");

assert.equal(
  claimMissionEvent({ ...event, event_id: "run-42:2:workflow_failed" }, "user-a", storage, now + 3),
  true,
  "a new retry attempt remains a distinct event",
);
const expiredStorage = createStorage();
expiredStorage.setItem(MISSION_EVENT_STORAGE_KEY, JSON.stringify([{
  key: "user-expired:team-a:run-42:1:workflow_failed",
  seenAt: now,
}]));
assert.equal(
  claimMissionEvent(event, "user-expired", expiredStorage, now + MISSION_EVENT_DEDUPE_TTL_MS + 1),
  true,
  "events expire after the dedupe window",
);
assert.equal(
  claimMissionEvent({ ...event, event_id: " " }, "user-a", storage, now + 4),
  false,
  "empty event identities are rejected",
);
assert.equal(
  claimMissionEvent({ ...event, event_id: "storage-blocked" }, "user-a", {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
  }, now + 5),
  true,
  "storage failures fall back to in-memory deduplication",
);

console.log("Mission event deduplication tests passed (11 assertions).");
