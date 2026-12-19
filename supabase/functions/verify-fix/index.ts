import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";
import { requireAuth, requireTeamRole, writeAudit } from "../_shared/auth.ts";
import { getActiveRepositoryMapping } from "../_shared/repository-access.ts";
import { evaluateFixVerification } from "../_shared/fix-verification.ts";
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
        "Use POST to verify a workflow fix.",
      );
    }

    const context = await requireAuth(request);
    const body = await readJsonObject(request);
    const teamId = typeof body.team_id === "string" ? body.team_id : "";
    const originalRunId = Number(body.original_run_id);
    const verificationRunId = Number(body.verification_run_id);

    if (!UUID_PATTERN.test(teamId)) {
      throw new HttpError(
        400,
        "INVALID_TEAM_ID",
        "A valid workspace ID is required.",
      );
    }
    if (
      !Number.isSafeInteger(originalRunId) ||
      originalRunId <= 0 ||
      !Number.isSafeInteger(verificationRunId) ||
      verificationRunId <= 0 ||
      originalRunId === verificationRunId
    ) {
      throw new HttpError(
        400,
        "INVALID_RUN_PAIR",
        "Select two different workflow runs to verify the fix.",
      );
    }

    await requireTeamRole(context, teamId, ["owner", "admin", "member"]);

    const { data: runRows, error: runsError } = await context.admin
      .from("workflow_runs")
      .select(
        "github_run_id,team_id,github_repo_id,workflow_name,run_number,head_sha,status,conclusion,completed_at,github_updated_at",
      )
      .eq("team_id", teamId)
      .in("github_run_id", [originalRunId, verificationRunId]);

    if (runsError) {
      throw new HttpError(
        500,
        "RUN_LOOKUP_FAILED",
        "Workflow runs could not be loaded for verification.",
      );
    }

    const original = runRows?.find((run) =>
      Number(run.github_run_id) === originalRunId
    );
    const verification = runRows?.find((run) =>
      Number(run.github_run_id) === verificationRunId
    );

    if (!original || !verification) {
      throw new HttpError(
        404,
        "RUN_NOT_FOUND",
        "Both workflow runs must exist in the selected workspace.",
      );
    }

    if (
      Number(original.github_repo_id) !== Number(verification.github_repo_id) ||
      original.workflow_name !== verification.workflow_name
    ) {
      throw new HttpError(
        409,
        "RUNS_NOT_COMPARABLE",
        "Verification runs must belong to the same repository and workflow.",
      );
    }

    const repositoryId = Number(original.github_repo_id);
    const repository = await getActiveRepositoryMapping(
      context.admin,
      teamId,
      repositoryId,
    );
    if (!repository) {
      throw new HttpError(
        409,
        "REPOSITORY_NOT_MAPPED",
        "The repository is no longer actively connected to this workspace.",
      );
    }

    const result = evaluateFixVerification(
      {
        github_run_id: Number(original.github_run_id),
        github_repo_id: repositoryId,
        workflow_name: String(original.workflow_name),
        run_number: Number(original.run_number),
        head_sha: typeof original.head_sha === "string"
          ? original.head_sha
          : null,
        status: typeof original.status === "string" ? original.status : null,
        conclusion: typeof original.conclusion === "string"
          ? original.conclusion
          : null,
        completed_at: resolveWorkflowRunCompletedAt(
          original.status,
          original.completed_at,
          original.github_updated_at,
        ),
      },
      {
        github_run_id: Number(verification.github_run_id),
        github_repo_id: Number(verification.github_repo_id),
        workflow_name: String(verification.workflow_name),
        run_number: Number(verification.run_number),
        head_sha: typeof verification.head_sha === "string"
          ? verification.head_sha
          : null,
        status: typeof verification.status === "string"
          ? verification.status
          : null,
        conclusion: typeof verification.conclusion === "string"
          ? verification.conclusion
          : null,
        completed_at: resolveWorkflowRunCompletedAt(
          verification.status,
          verification.completed_at,
          verification.github_updated_at,
        ),
      },
    );

    const record = {
      team_id: teamId,
      github_repo_id: repositoryId,
      original_run_id: originalRunId,
      verification_run_id: verificationRunId,
      status: result.status,
      commit_changed: result.commit_changed,
      original_commit_sha: result.original_commit_sha,
      verification_commit_sha: result.verification_commit_sha,
      evidence: result.evidence,
      limitation: result.limitation,
      actor_user_id: context.user.id,
      checked_at: new Date().toISOString(),
    };

    const { data: saved, error: saveError } = await context.admin
      .from("fix_verifications")
      .upsert(record, {
        onConflict: "team_id,original_run_id,verification_run_id",
      })
      .select(
        "id,team_id,github_repo_id,original_run_id,verification_run_id,status,commit_changed,original_commit_sha,verification_commit_sha,evidence,limitation,actor_user_id,checked_at",
      )
      .single();

    if (saveError || !saved) {
      console.error("Fix verification persistence failed", {
        code: saveError?.code ?? "NO_ROW_RETURNED",
      });
      throw new HttpError(
        500,
        "FIX_VERIFICATION_SAVE_FAILED",
        "The workflow verification result could not be saved.",
      );
    }

    await writeAudit(
      context.admin,
      teamId,
      context.user.id,
      "workflow.fix_verification_checked",
      {
        original_run_id: originalRunId,
        verification_run_id: verificationRunId,
        status: result.status,
        commit_changed: result.commit_changed,
      },
    );

    return jsonResponse(request, {
      ok: true,
      verification: saved,
      interpretation: result.limitation,
    });
  } catch (error) {
    return handleError(request, error);
  }
});
