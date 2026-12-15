import { assertEquals } from "@std/assert";
import {
  evaluateFixVerification,
  type VerificationRunSnapshot,
} from "../_shared/fix-verification.ts";

const original: VerificationRunSnapshot = {
  github_run_id: 1001,
  github_repo_id: 2001,
  workflow_name: "CI",
  run_number: 10,
  head_sha: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  status: "completed",
  conclusion: "failure",
  completed_at: "2026-12-01T10:00:00.000Z",
};

function followUp(
  overrides: Partial<VerificationRunSnapshot> = {},
): VerificationRunSnapshot {
  return {
    github_run_id: 1002,
    github_repo_id: 2001,
    workflow_name: "CI",
    run_number: 11,
    head_sha: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    status: "completed",
    conclusion: "success",
    completed_at: "2026-12-01T11:00:00.000Z",
    ...overrides,
  };
}

Deno.test("fix verification records a later successful workflow after a new commit", () => {
  const result = evaluateFixVerification(original, followUp());
  assertEquals(result.status, "passed_after_change");
  assertEquals(result.commit_changed, true);
  assertEquals(result.evidence.length, 3);
  assertEquals(result.limitation.includes("not proof"), true);
});

Deno.test("fix verification labels same-commit success as recovery, not a verified fix", () => {
  const result = evaluateFixVerification(
    original,
    followUp({ head_sha: original.head_sha }),
  );
  assertEquals(result.status, "recovered_without_change");
  assertEquals(result.commit_changed, false);
  assertEquals(result.limitation.includes("retry or transient recovery"), true);
});

Deno.test("fix verification reports a failing follow-up as not verified", () => {
  const result = evaluateFixVerification(
    original,
    followUp({ conclusion: "failure" }),
  );
  assertEquals(result.status, "verification_failed");
  assertEquals(result.commit_changed, true);
});

Deno.test("fix verification rejects unrelated, older or incomplete runs", () => {
  const unrelated = evaluateFixVerification(
    original,
    followUp({ github_repo_id: 3001 }),
  );
  assertEquals(unrelated.status, "insufficient_data");

  const older = evaluateFixVerification(
    original,
    followUp({ completed_at: "2026-12-01T09:00:00.000Z" }),
  );
  assertEquals(older.status, "insufficient_data");

  const incomplete = evaluateFixVerification(
    original,
    followUp({ head_sha: null }),
  );
  assertEquals(incomplete.status, "insufficient_data");
});
