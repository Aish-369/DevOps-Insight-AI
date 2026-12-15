export type FixVerificationStatus =
  | "passed_after_change"
  | "recovered_without_change"
  | "verification_failed"
  | "insufficient_data";

export interface VerificationRunSnapshot {
  github_run_id: number;
  github_repo_id: number;
  workflow_name: string;
  run_number: number;
  head_sha: string | null;
  status: string | null;
  conclusion: string | null;
  completed_at: string | null;
}

export interface FixVerificationResult {
  status: FixVerificationStatus;
  commit_changed: boolean | null;
  original_commit_sha: string | null;
  verification_commit_sha: string | null;
  evidence: string[];
  limitation: string;
}

/**
 * Compares two completed runs of the same workflow. A green run after a new
 * commit is evidence of recovery, not proof that the commit caused it.
 */
export function evaluateFixVerification(
  original: VerificationRunSnapshot,
  verification: VerificationRunSnapshot,
): FixVerificationResult {
  const evidence: string[] = [];
  const originalCompletedAt = original.completed_at
    ? Date.parse(original.completed_at)
    : Number.NaN;
  const verificationCompletedAt = verification.completed_at
    ? Date.parse(verification.completed_at)
    : Number.NaN;

  if (
    original.github_run_id === verification.github_run_id ||
    original.github_repo_id !== verification.github_repo_id ||
    original.workflow_name !== verification.workflow_name ||
    original.status !== "completed" ||
    original.conclusion !== "failure" ||
    verification.status !== "completed" ||
    !["success", "failure", "timed_out"].includes(
      verification.conclusion ?? "",
    ) ||
    !Number.isFinite(originalCompletedAt) ||
    !Number.isFinite(verificationCompletedAt) ||
    verificationCompletedAt <= originalCompletedAt
  ) {
    return {
      status: "insufficient_data",
      commit_changed: null,
      original_commit_sha: original.head_sha,
      verification_commit_sha: verification.head_sha,
      evidence,
      limitation:
        "Verification requires a later, separate completed run of the same repository and workflow, following an original failed run.",
    };
  }

  evidence.push(
    `Original workflow run #${original.run_number} completed with failure.`,
    `Follow-up workflow run #${verification.run_number} completed with ${verification.conclusion}.`,
  );

  const commitChanged = original.head_sha && verification.head_sha
    ? original.head_sha !== verification.head_sha
    : null;

  if (verification.conclusion !== "success") {
    evidence.push("The follow-up workflow did not complete successfully.");
    return {
      status: "verification_failed",
      commit_changed: commitChanged,
      original_commit_sha: original.head_sha,
      verification_commit_sha: verification.head_sha,
      evidence,
      limitation:
        "The follow-up workflow is still failing or timed out. The proposed fix has not passed workflow verification.",
    };
  }

  if (!original.head_sha || !verification.head_sha) {
    return {
      status: "insufficient_data",
      commit_changed: null,
      original_commit_sha: original.head_sha,
      verification_commit_sha: verification.head_sha,
      evidence,
      limitation:
        "Both workflow runs need commit SHA metadata before the change can be compared.",
    };
  }

  evidence.push(
    commitChanged
      ? `Commit changed from ${original.head_sha.slice(0, 12)} to ${
        verification.head_sha.slice(0, 12)
      }.`
      : `Both successful and failed runs used commit ${
        verification.head_sha.slice(0, 12)
      }.`,
  );

  return {
    status: commitChanged ? "passed_after_change" : "recovered_without_change",
    commit_changed: commitChanged,
    original_commit_sha: original.head_sha,
    verification_commit_sha: verification.head_sha,
    evidence,
    limitation: commitChanged
      ? "A newer commit passed this workflow. This is verification evidence, not proof the code change caused the recovery; review the diff and test coverage before accepting the fix."
      : "The same commit passed on a later run. Treat this as a retry or transient recovery, not a verified code fix.",
  };
}
