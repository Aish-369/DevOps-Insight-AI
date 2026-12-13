/**
 * Evidence comparison primitives for CI investigations.
 *
 * A temporal association between a commit and a failure is not proof of
 * causation. These helpers deliberately cap confidence until corroborating
 * evidence is available from logs, changed files and a relevant baseline run.
 */
export interface WorkflowRunEvidence {
  github_run_id: number;
  github_repo_id: number;
  workflow_name: string;
  head_sha: string | null;
  head_branch: string | null;
  conclusion: string | null;
  completed_at: string | null;
}

export interface RootCauseHypothesis {
  hypothesis: string;
  supporting_evidence: string[];
  contradicting_evidence: string[];
  commit_sha: string | null;
  changed_files: string[];
  confidence: "low" | "medium";
  recommended_next_investigation: string;
}

export interface RootCauseComparison {
  current_run_id: number;
  previous_successful_run_id: number | null;
  comparable_baseline: boolean;
  changed_commit: boolean | null;
  changed_files: string[];
  error_evidence: string[];
  hypotheses: RootCauseHypothesis[];
  limitation: string | null;
}

const MAX_FILES = 40;
const MAX_EVIDENCE_LINES = 8;
const MAX_LINE_LENGTH = 400;

function cleanEvidenceLines(lines: string[]): string[] {
  const unique = new Set<string>();
  for (const raw of lines) {
    const line = raw.trim().slice(0, MAX_LINE_LENGTH);
    if (line) unique.add(line);
    if (unique.size >= MAX_EVIDENCE_LINES) break;
  }
  return [...unique];
}

function cleanPaths(paths: string[]): string[] {
  const unique = new Set<string>();
  for (const raw of paths) {
    const path = raw.trim().replaceAll("\\\\", "/");
    if (!path || path.startsWith("/") || path.split("/").includes("..")) {
      continue;
    }
    unique.add(path.slice(0, 240));
    if (unique.size >= MAX_FILES) break;
  }
  return [...unique];
}

export function compareWorkflowRuns(
  current: WorkflowRunEvidence,
  previousSuccessful: WorkflowRunEvidence | null,
  changedFiles: string[],
  errorEvidence: string[],
): RootCauseComparison {
  const files = cleanPaths(changedFiles);
  const errors = cleanEvidenceLines(errorEvidence);
  const sameRepository = previousSuccessful !== null &&
    current.github_repo_id === previousSuccessful.github_repo_id;
  const sameWorkflow = previousSuccessful !== null &&
    current.workflow_name === previousSuccessful.workflow_name;
  const comparable = Boolean(
    previousSuccessful &&
      sameRepository &&
      sameWorkflow &&
      previousSuccessful.conclusion === "success",
  );

  if (!comparable || !previousSuccessful) {
    return {
      current_run_id: current.github_run_id,
      previous_successful_run_id: null,
      comparable_baseline: false,
      changed_commit: null,
      changed_files: files,
      error_evidence: errors,
      hypotheses: [],
      limitation:
        "Insufficient evidence to determine the root cause. No relevant successful baseline run is available.",
    };
  }

  if (errors.length === 0) {
    return {
      current_run_id: current.github_run_id,
      previous_successful_run_id: previousSuccessful.github_run_id,
      comparable_baseline: true,
      changed_commit: current.head_sha !== previousSuccessful.head_sha,
      changed_files: files,
      error_evidence: [],
      hypotheses: [],
      limitation:
        "Insufficient evidence to determine the root cause. No verifiable error excerpt was supplied.",
    };
  }

  const changedCommit = current.head_sha !== previousSuccessful.head_sha;
  if ((changedCommit && files.length === 0) || !current.head_sha) {
    return {
      current_run_id: current.github_run_id,
      previous_successful_run_id: previousSuccessful.github_run_id,
      comparable_baseline: true,
      changed_commit: current.head_sha !== previousSuccessful.head_sha,
      changed_files: files,
      error_evidence: errors,
      hypotheses: [],
      limitation:
        "Insufficient evidence to determine the root cause. Commit-to-file change evidence is missing.",
    };
  }

  const hypothesis: RootCauseHypothesis = {
    hypothesis: changedCommit
      ? "The failing run uses a different commit from the last comparable successful run; the listed file changes are candidates for investigation, not confirmed causes."
      : "The failing run uses the same commit as the last comparable successful run; investigate environment drift, external dependencies, flaky tests, or differing workflow inputs.",
    supporting_evidence: [
      "Current run " + current.github_run_id + " concluded " +
      String(current.conclusion ?? "unsuccessful") + ".",
      "Previous successful run " + previousSuccessful.github_run_id +
      " is for the same repository and workflow.",
      ...errors.map((line) => "Log evidence: " + line),
      ...(changedCommit ? files.map((path) => "Changed file: " + path) : []),
    ].slice(0, MAX_EVIDENCE_LINES),
    contradicting_evidence: changedCommit
      ? [
        "A commit difference alone does not establish that any changed file caused the failure.",
      ]
      : [
        "The same commit succeeded previously, which weakens a source-change hypothesis.",
      ],
    commit_sha: current.head_sha,
    changed_files: files,
    confidence: "low",
    recommended_next_investigation: changedCommit
      ? "Inspect the first failing step, compare the changed files with its command and error, then run a focused regression test before attributing causation."
      : "Compare runner image, dependency cache, secrets availability, external service status, workflow inputs and run attempt metadata.",
  };

  return {
    current_run_id: current.github_run_id,
    previous_successful_run_id: previousSuccessful.github_run_id,
    comparable_baseline: true,
    changed_commit: changedCommit,
    changed_files: files,
    error_evidence: errors,
    hypotheses: [hypothesis],
    limitation:
      "Commit and log correlation is investigative evidence only; causation has not been verified.",
  };
}
