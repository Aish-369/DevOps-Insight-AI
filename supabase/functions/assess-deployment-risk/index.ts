import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";
import { requireAuth, requireTeamRole, writeAudit } from "../_shared/auth.ts";
import {
  createInstallationToken,
  githubInstallationRequest,
} from "../_shared/github.ts";
import { getActiveRepositoryMapping } from "../_shared/repository-access.ts";
import { assessDeploymentRisk } from "../_shared/deployment-risk.ts";
import { resolveWorkflowRunCompletedAt } from "../_shared/workflow-attempts.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(async (request: Request) => {
  const options = preflight(request);
  if (options) return options;

  try {
    assertAllowedOrigin(request);
    if (request.method !== "POST") {
      throw new HttpError(
        405,
        "METHOD_NOT_ALLOWED",
        "Use POST to assess deployment risk.",
      );
    }

    const context = await requireAuth(request);
    const body = await readJsonObject(request);
    const teamId = typeof body.team_id === "string" ? body.team_id : "";
    const runId = Number(body.run_id);

    if (!UUID_PATTERN.test(teamId)) {
      throw new HttpError(
        400,
        "INVALID_TEAM_ID",
        "A valid workspace ID is required.",
      );
    }
    if (!Number.isSafeInteger(runId) || runId <= 0) {
      throw new HttpError(
        400,
        "INVALID_RUN_ID",
        "A valid completed workflow run ID is required.",
      );
    }

    await requireTeamRole(context, teamId, ["owner", "admin", "member"]);

    const { data: targetRun, error: targetError } = await context.admin
      .from("workflow_runs")
      .select(
        "github_run_id,team_id,github_repo_id,workflow_name,head_sha,status,conclusion,completed_at,github_updated_at",
      )
      .eq("team_id", teamId)
      .eq("github_run_id", runId)
      .maybeSingle();

    if (targetError) {
      throw new HttpError(
        500,
        "TARGET_RUN_LOOKUP_FAILED",
        "The selected workflow run could not be verified.",
      );
    }
    if (!targetRun) {
      throw new HttpError(
        404,
        "TARGET_RUN_NOT_FOUND",
        "The selected workflow run was not found in this workspace.",
      );
    }
    if (
      targetRun.status !== "completed" || targetRun.conclusion !== "success"
    ) {
      throw new HttpError(
        409,
        "RUN_NOT_DEPLOYABLE",
        "Risk assessment is available only for a completed successful CI run.",
      );
    }

    const targetCompletedAt = resolveWorkflowRunCompletedAt(
      targetRun.status,
      targetRun.completed_at,
      targetRun.github_updated_at,
    );

    if (!targetCompletedAt) {
      throw new HttpError(
        409,
        "RUN_COMPLETION_TIME_MISSING",
        "The workflow run has no completion timestamp for a historical comparison.",
      );
    }

    const repositoryId = Number(targetRun.github_repo_id);
    const repository = await getActiveRepositoryMapping(
      context.admin,
      teamId,
      repositoryId,
    );
    if (
      !repository ||
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repository.full_name)
    ) {
      throw new HttpError(
        409,
        "REPOSITORY_NOT_MAPPED",
        "The repository is not actively connected to this workspace.",
      );
    }

    const { data: history, error: historyError } = await context.admin
      .from("workflow_runs")
      .select(
        "github_run_id,head_sha,conclusion,is_flaky,completed_at,github_updated_at,status",
      )
      .eq("team_id", teamId)
      .eq("github_repo_id", repositoryId)
      .eq("workflow_name", targetRun.workflow_name)
      .eq("status", "completed")
      .neq("github_run_id", runId)
      .lte("github_updated_at", targetCompletedAt)
      .order("github_updated_at", { ascending: false })
      .limit(30);

    if (historyError) {
      throw new HttpError(
        500,
        "RUN_HISTORY_LOOKUP_FAILED",
        "Recent workflow history could not be loaded.",
      );
    }

    const completedRuns = (history ?? []).filter((item) =>
      item.conclusion === "success" ||
      item.conclusion === "failure" ||
      item.conclusion === "timed_out"
    );
    const failureCount = completedRuns.filter((item) =>
      item.conclusion === "failure" || item.conclusion === "timed_out"
    ).length;
    const flakyRunCount = completedRuns.filter((item) =>
      item.is_flaky === true
    ).length;
    const recentFailureCount = completedRuns.slice(0, 10).filter((item) =>
      item.conclusion === "failure" || item.conclusion === "timed_out"
    ).length;

    let changedFiles: string[] = [];
    let baselineAvailable = false;
    const baseline = completedRuns.find((item) => {
      const itemCompletedAt = resolveWorkflowRunCompletedAt(
        item.status,
        item.completed_at,
        item.github_updated_at,
      );
      return Number(item.github_run_id) !== runId &&
        item.conclusion === "success" &&
        typeof item.head_sha === "string" &&
        item.head_sha.length > 0 &&
        Boolean(itemCompletedAt) &&
        Date.parse(itemCompletedAt ?? "") < Date.parse(targetCompletedAt) &&
        typeof targetRun.head_sha === "string" &&
        item.head_sha !== targetRun.head_sha;
    });

    if (baseline && targetRun.head_sha) {
      try {
        const token = await createInstallationToken(repository.installation_id);
        const comparison = await githubInstallationRequest<{
          files?: Array<{ filename?: string }>;
        }>(
          token,
          "/repos/" + repository.full_name + "/compare/" +
            encodeURIComponent(baseline.head_sha) + "..." +
            encodeURIComponent(targetRun.head_sha) + "?per_page=100",
        );
        changedFiles = Array.isArray(comparison.data.files)
          ? comparison.data.files
            .map((file) =>
              typeof file.filename === "string" ? file.filename : ""
            )
            .filter(Boolean)
            .slice(0, 100)
          : [];
        baselineAvailable = true;
      } catch (error) {
        console.warn("Deployment risk commit comparison unavailable", {
          error_name: error instanceof Error ? error.name : "UnknownError",
        });
      }
    }

    const assessment = assessDeploymentRisk({
      sampleSize: completedRuns.length,
      failureCount,
      flakyRunCount,
      recentFailureCount,
      changedFiles,
    });

    const evidence = [
      `Analyzed ${completedRuns.length} completed run(s) for workflow "${targetRun.workflow_name}".`,
      `${failureCount} of those runs ended in failure.`,
      `${flakyRunCount} run(s) are marked flaky.`,
      baselineAvailable
        ? `Compared commit ${
          String(baseline?.head_sha).slice(0, 12)
        } with target ${String(targetRun.head_sha).slice(0, 12)}.`
        : "A comparable successful commit baseline was unavailable; changed-file analysis is incomplete.",
    ];

    const record = {
      team_id: teamId,
      github_repo_id: repositoryId,
      github_run_id: runId,
      risk_level: assessment.risk_level,
      sample_size: completedRuns.length,
      failure_count: failureCount,
      historical_failure_rate: assessment.historical_failure_rate,
      flaky_run_count: flakyRunCount,
      risk_factors: assessment.risk_factors,
      changed_files: changedFiles,
      recommended_checks: assessment.recommended_checks,
      evidence,
      limitation: assessment.limitation ??
        (!baselineAvailable
          ? "Changed-file analysis was unavailable; risk is based on workflow history only."
          : null),
      assessed_at: new Date().toISOString(),
    };

    const { data: saved, error: saveError } = await context.admin
      .from("deployment_risk_assessments")
      .upsert(record, { onConflict: "team_id,github_run_id" })
      .select(
        "id,team_id,github_repo_id,github_run_id,risk_level,sample_size,failure_count,historical_failure_rate,flaky_run_count,risk_factors,changed_files,recommended_checks,evidence,limitation,assessed_at",
      )
      .single();

    if (saveError || !saved) {
      console.error("Deployment risk assessment persistence failed", {
        code: saveError?.code ?? "NO_ROW_RETURNED",
      });
      throw new HttpError(
        500,
        "RISK_ASSESSMENT_SAVE_FAILED",
        "The deployment risk assessment could not be saved.",
      );
    }

    await writeAudit(
      context.admin,
      teamId,
      context.user.id,
      "deployment.risk_assessed",
      {
        github_run_id: runId,
        github_repo_id: repositoryId,
        risk_level: assessment.risk_level,
        sample_size: completedRuns.length,
      },
    );

    return jsonResponse(request, {
      ok: true,
      assessment: saved,
      interpretation:
        "Historical workflow failure rate is descriptive history, not a calibrated probability that this deployment will fail.",
    });
  } catch (error) {
    return handleError(request, error);
  }
});
