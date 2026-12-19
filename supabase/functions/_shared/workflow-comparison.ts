import type { SupabaseClient } from "@supabase/supabase-js";
import { githubInstallationRequest } from "./github.ts";
import {
  compareWorkflowRuns,
  type RootCauseComparison,
  type WorkflowRunEvidence,
} from "./root-cause-evidence.ts";

interface ComparisonInput {
  admin: SupabaseClient;
  installationId: number;
  repository: string;
  teamId: string;
  currentRun: WorkflowRunEvidence;
  errorEvidence: string[];
}

/**
 * Builds an additive, evidence-limited comparison for the current failed run.
 * Baseline lookup is tenant/repository/workflow scoped. GitHub diff failures
 * degrade to an explicit insufficient-evidence result; they never fail the
 * existing log-analysis endpoint.
 */
export async function buildRootCauseComparison(
  input: ComparisonInput,
  installationTokenFactory: (installationId: number) => Promise<string>,
): Promise<RootCauseComparison> {
  const { data: baseline, error } = await input.admin
    .from("workflow_runs")
    .select(
      "github_run_id,github_repo_id,workflow_name,head_sha,head_branch,conclusion,completed_at,github_updated_at",
    )
    .eq("team_id", input.teamId)
    .eq("github_repo_id", input.currentRun.github_repo_id)
    .eq("workflow_name", input.currentRun.workflow_name)
    .eq("status", "completed")
    .eq("conclusion", "success")
    .not("head_sha", "is", null)
    .neq("github_run_id", input.currentRun.github_run_id)
    .order("github_updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !baseline) {
    return compareWorkflowRuns(input.currentRun, null, [], input.errorEvidence);
  }

  const previous: WorkflowRunEvidence = {
    github_run_id: Number(baseline.github_run_id),
    github_repo_id: Number(baseline.github_repo_id),
    workflow_name: String(baseline.workflow_name),
    head_sha: baseline.head_sha,
    head_branch: baseline.head_branch,
    conclusion: baseline.conclusion,
    completed_at: baseline.completed_at ?? baseline.github_updated_at,
  };

  if (
    !input.currentRun.head_sha ||
    !previous.head_sha ||
    input.currentRun.head_sha === previous.head_sha
  ) {
    return compareWorkflowRuns(
      input.currentRun,
      previous,
      [],
      input.errorEvidence,
    );
  }

  try {
    const token = await installationTokenFactory(input.installationId);
    const response = await githubInstallationRequest<{
      files?: Array<{ filename?: string }>;
    }>(
      token,
      "/repos/" + input.repository + "/compare/" +
        encodeURIComponent(previous.head_sha) + "..." +
        encodeURIComponent(input.currentRun.head_sha) + "?per_page=100",
    );
    const changedFiles = Array.isArray(response.data.files)
      ? response.data.files
        .map((file) => typeof file.filename === "string" ? file.filename : "")
        .filter(Boolean)
        .slice(0, 40)
      : [];

    return compareWorkflowRuns(
      input.currentRun,
      previous,
      changedFiles,
      input.errorEvidence,
    );
  } catch (error) {
    // Do not log repository content, tokens, request URLs or provider bodies.
    console.warn("Root-cause commit comparison unavailable", {
      error_name: error instanceof Error ? error.name : "UnknownError",
    });
    return compareWorkflowRuns(
      input.currentRun,
      previous,
      [],
      input.errorEvidence,
    );
  }
}
