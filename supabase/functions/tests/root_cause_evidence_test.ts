import { assertEquals } from "@std/assert";
import {
  compareWorkflowRuns,
  type WorkflowRunEvidence,
} from "../_shared/root-cause-evidence.ts";

const current: WorkflowRunEvidence = {
  github_run_id: 200,
  github_repo_id: 10,
  workflow_name: "CI",
  head_sha: "new-sha",
  head_branch: "feature/test",
  conclusion: "failure",
  completed_at: "2026-12-13T10:00:00Z",
};

const successful: WorkflowRunEvidence = {
  github_run_id: 100,
  github_repo_id: 10,
  workflow_name: "CI",
  head_sha: "old-sha",
  head_branch: "main",
  conclusion: "success",
  completed_at: "2026-12-12T10:00:00Z",
};

Deno.test("root cause comparison requires a relevant successful baseline", () => {
  const result = compareWorkflowRuns(current, null, ["src/app.ts"], ["TS2322"]);
  assertEquals(result.comparable_baseline, false);
  assertEquals(result.hypotheses.length, 0);
  assertEquals(result.limitation?.startsWith("Insufficient evidence"), true);
});

Deno.test("root cause comparison records changed files without claiming causation", () => {
  const result = compareWorkflowRuns(
    current,
    successful,
    ["src/app.ts", "../outside", "/absolute/path", "src/app.ts"],
    ["error TS2322: Type mismatch", "error TS2322: Type mismatch"],
  );
  assertEquals(result.comparable_baseline, true);
  assertEquals(result.changed_commit, true);
  assertEquals(result.changed_files, ["src/app.ts"]);
  assertEquals(result.error_evidence, ["error TS2322: Type mismatch"]);
  assertEquals(result.hypotheses[0].confidence, "low");
  assertEquals(
    result.hypotheses[0].contradicting_evidence.length > 0,
    true,
  );
  assertEquals(
    result.limitation?.includes("causation has not been verified"),
    true,
  );
});

Deno.test("root cause comparison rejects a successful run from another repository", () => {
  const otherRepo = { ...successful, github_repo_id: 99 };
  const result = compareWorkflowRuns(current, otherRepo, ["src/app.ts"], [
    "TS2322",
  ]);
  assertEquals(result.comparable_baseline, false);
  assertEquals(result.hypotheses.length, 0);
});

Deno.test("root cause comparison reports missing log evidence", () => {
  const result = compareWorkflowRuns(current, successful, ["src/app.ts"], []);
  assertEquals(result.hypotheses.length, 0);
  assertEquals(
    result.limitation?.includes("No verifiable error excerpt"),
    true,
  );
});

Deno.test("same commit points investigation toward environment drift, not changed code", () => {
  const sameCommit = { ...current, head_sha: successful.head_sha };
  const result = compareWorkflowRuns(
    sameCommit,
    successful,
    ["src/app.ts"],
    ["Connection timed out"],
  );
  assertEquals(result.changed_commit, false);
  assertEquals(
    result.hypotheses[0].hypothesis.includes("same commit"),
    true,
  );
});
