import assert from "node:assert/strict";
import { getGithubSyncOutcome } from "../src/lib/githubSyncOutcome.js";

assert.deepEqual(getGithubSyncOutcome({ ok: true, repository_count: 3 }), {
  complete: true,
  repositoryCount: 3,
});
assert.deepEqual(
  getGithubSyncOutcome({ ok: true, partial: true, repository_count: 3 }),
  { complete: false, reason: "partial" },
);
assert.deepEqual(getGithubSyncOutcome({ ok: false, repository_count: 3 }), {
  complete: false,
  reason: "not-complete",
});
assert.deepEqual(getGithubSyncOutcome({ ok: true }), {
  complete: false,
  reason: "invalid-count",
});
assert.deepEqual(
  getGithubSyncOutcome({ ok: true, repository_count: "3" }),
  { complete: false, reason: "invalid-count" },
);
assert.deepEqual(getGithubSyncOutcome({ ok: true, repository_count: -1 }), {
  complete: false,
  reason: "invalid-count",
});
assert.deepEqual(getGithubSyncOutcome(null), {
  complete: false,
  reason: "not-complete",
});

console.log("GitHub sync outcome: 7 assertions passed.");
