import { createInstallationToken } from "../_shared/github.ts";
import { requireAuth, requireTeamRole, writeAudit } from "../_shared/auth.ts";
import {
  assertAllowedOrigin,
  fetchWithTimeout,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
  readResponseBytes,
} from "../_shared/http.ts";
import { redactSecrets, sha256Hex } from "../_shared/security.ts";
import { unzipSync } from "fflate";
import { getActiveRepositoryMapping } from "../_shared/repository-access.ts";
import { analyzeLogsWithRules } from "../_shared/rule-analysis.ts";
import { InferenceService } from "../_shared/ai-inference.ts";
import { CloudflareWorkersAIProvider } from "../_shared/cloudflare-workers-ai.ts";
import { OpenAICompatibleProvider } from "../_shared/openai-compatible-provider.ts";
import { buildRootCauseComparison } from "../_shared/workflow-comparison.ts";
import { resolveWorkflowRunCompletedAt } from "../_shared/workflow-attempts.ts";
import { validateFixPlan } from "../_shared/fix-validation.ts";
import { updateTroubleshootingMemory } from "../_shared/troubleshooting-memory.ts";

const MAX_LOG_ARCHIVE_BYTES = 20 * 1024 * 1024;
const MAX_LOG_TEXT_CHARS = 120_000;
const MAX_LOG_ENTRY_BYTES = 1_000_000;
const MAX_LOG_ARCHIVE_FILES = 200;
const MAX_LOG_TOTAL_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;
const ANALYSIS_RULESET_VERSION = "ci-rules-v4";

async function fetchRunLogs(
  installationId: number,
  repository: string,
  runId: number,
): Promise<string> {
  const token = await createInstallationToken(installationId);
  const response = await fetchWithTimeout(
    "https://api.github.com/repos/" + repository + "/actions/runs/" + runId +
      "/logs",
    {
      headers: {
        authorization: "Bearer " + token,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
      },
      redirect: "follow",
    },
    20_000,
  );

  if (!response.ok) {
    console.error("GitHub run logs request failed", {
      status: response.status,
      runId,
    });
    throw new HttpError(
      502,
      "GITHUB_LOGS_UNAVAILABLE",
      "GitHub workflow logs are not available for this run.",
    );
  }

  const contentLength = Number(response.headers.get("content-length") ?? "0");
  if (contentLength > MAX_LOG_ARCHIVE_BYTES) {
    throw new HttpError(
      413,
      "GITHUB_LOG_ARCHIVE_TOO_LARGE",
      "The workflow log archive exceeds the analysis size limit.",
    );
  }

  const archive = await readResponseBytes(
    response,
    MAX_LOG_ARCHIVE_BYTES,
    "GITHUB_LOG_ARCHIVE_TOO_LARGE",
  );
  if (archive.byteLength === 0) {
    throw new HttpError(
      413,
      "GITHUB_LOG_ARCHIVE_TOO_LARGE",
      "The workflow log archive is empty or exceeds the analysis size limit.",
    );
  }

  let files: Record<string, Uint8Array>;
  let archiveFileCount = 0;
  let totalUncompressedBytes = 0;
  try {
    files = unzipSync(archive, {
      filter: (file) => {
        archiveFileCount += 1;
        totalUncompressedBytes += file.originalSize;
        if (
          archiveFileCount > MAX_LOG_ARCHIVE_FILES ||
          totalUncompressedBytes > MAX_LOG_TOTAL_UNCOMPRESSED_BYTES
        ) {
          throw new HttpError(
            413,
            "GITHUB_LOG_ARCHIVE_EXPANSION_LIMIT",
            "The workflow log archive expands beyond the analysis safety limit.",
          );
        }
        return file.originalSize <= MAX_LOG_ENTRY_BYTES &&
          /\.txt$/i.test(file.name);
      },
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(
      502,
      "GITHUB_LOG_ARCHIVE_INVALID",
      "GitHub returned an unreadable workflow log archive.",
    );
  }

  const parts: string[] = [];
  let totalChars = 0;
  for (const name of Object.keys(files).sort()) {
    const file = files[name];
    if (!file || file.byteLength > MAX_LOG_ENTRY_BYTES) continue;
    const text = new TextDecoder().decode(file);
    const remaining = MAX_LOG_TEXT_CHARS - totalChars;
    if (remaining <= 0) break;
    const excerpt = text.slice(-remaining);
    parts.push("### " + name + "\n" + excerpt);
    totalChars += excerpt.length;
  }

  if (parts.length === 0) {
    throw new HttpError(
      422,
      "GITHUB_LOGS_EMPTY",
      "This workflow run does not contain readable text logs.",
    );
  }

  return redactSecrets(parts.join("\n\n")).slice(-MAX_LOG_TEXT_CHARS);
}

async function fetchJobLogs(
  installationId: number,
  repository: string,
  jobId: number,
): Promise<string> {
  const token = await createInstallationToken(installationId);
  const response = await fetchWithTimeout(
    "https://api.github.com/repos/" + repository + "/actions/jobs/" + jobId +
      "/logs",
    {
      headers: {
        authorization: "Bearer " + token,
        accept: "application/vnd.github+json",
        "x-github-api-version": "2022-11-28",
      },
      redirect: "follow",
    },
    20_000,
  );

  if (!response.ok) {
    console.error("GitHub job logs request failed", {
      status: response.status,
      jobId,
    });
    throw new HttpError(
      502,
      "GITHUB_JOB_LOGS_UNAVAILABLE",
      "GitHub logs are not available for this workflow job.",
    );
  }

  const bytes = await readResponseBytes(
    response,
    MAX_LOG_ARCHIVE_BYTES,
    "GITHUB_JOB_LOGS_TOO_LARGE",
  );
  const logText = new TextDecoder().decode(bytes).trim();
  if (!logText) {
    throw new HttpError(
      422,
      "GITHUB_JOB_LOGS_EMPTY",
      "This workflow job does not contain readable text logs.",
    );
  }

  return redactSecrets(logText).slice(-MAX_LOG_TEXT_CHARS);
}

Deno.serve(async (request: Request) => {
  const options = preflight(request);
  if (options) return options;

  try {
    assertAllowedOrigin(request);
    if (request.method !== "POST") {
      throw new HttpError(
        405,
        "METHOD_NOT_ALLOWED",
        "Use POST for this operation.",
      );
    }

    const context = await requireAuth(request);
    const body = await readJsonObject(request);
    const teamId = typeof body.team_id === "string" ? body.team_id : "";
    const runId = Number(body.run_id);
    const jobId = body.job_id === undefined || body.job_id === null
      ? null
      : Number(body.job_id);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(teamId) ||
      !Number.isSafeInteger(runId) || runId <= 0 ||
      (jobId !== null && (!Number.isSafeInteger(jobId) || jobId <= 0))
    ) {
      throw new HttpError(
        400,
        "INVALID_REQUEST",
        "A valid team, run and optional job ID are required.",
      );
    }

    await requireTeamRole(context, teamId, ["owner", "admin", "member"]);
    const { data: run, error: runError } = await context.admin
      .from("workflow_runs")
      .select(
        "github_run_id,team_id,github_repo_id,workflow_name,conclusion,status,head_sha,head_branch,completed_at,github_updated_at",
      )
      .eq("team_id", teamId)
      .eq("github_run_id", runId)
      .maybeSingle();

    if (runError || !run) {
      throw new HttpError(
        404,
        "WORKFLOW_RUN_NOT_FOUND",
        "The workflow run was not found for this team.",
      );
    }
    if (run.status !== "completed" || run.conclusion === "success") {
      throw new HttpError(
        409,
        "RUN_NOT_ANALYZABLE",
        "Only completed unsuccessful workflow runs can be analyzed.",
      );
    }

    let installationId = 0;
    const repository = await getActiveRepositoryMapping(
      context.admin,
      teamId,
      Number(run.github_repo_id),
    );

    if (!repository) {
      throw new HttpError(
        404,
        "REPOSITORY_NOT_FOUND",
        "The repository installation was not found.",
      );
    }
    installationId = Number(repository.installation_id);

    if (jobId !== null) {
      const { data, error } = await context.admin
        .from("workflow_jobs")
        .select("github_job_id,name,conclusion,failed_step_name")
        .eq("team_id", teamId)
        .eq("github_run_id", runId)
        .eq("github_job_id", jobId)
        .maybeSingle();
      if (error || !data) {
        throw new HttpError(
          404,
          "WORKFLOW_JOB_NOT_FOUND",
          "The workflow job was not found for this team run.",
        );
      }
    }

    const logText = jobId === null
      ? await fetchRunLogs(installationId, repository.full_name, runId)
      : await fetchJobLogs(installationId, repository.full_name, jobId);
    const signature = await sha256Hex(
      [
        ANALYSIS_RULESET_VERSION,
        teamId,
        runId,
        jobId ?? "all",
        logText,
      ].join(":"),
    );
    const { data: previous } = await context.admin
      .from("failure_analyses")
      .select(
        "id,category,cause,fix_steps,evidence,confidence,model,created_at,fix_validation",
      )
      .eq("team_id", teamId)
      .eq("signature", signature)
      .eq("status", "done")
      .maybeSingle();

    if (previous) {
      const rootCauseComparison = await buildRootCauseComparison({
        admin: context.admin,
        installationId,
        repository: repository.full_name,
        teamId,
        currentRun: {
          github_run_id: runId,
          github_repo_id: Number(run.github_repo_id),
          workflow_name: String(run.workflow_name),
          head_sha: run.head_sha,
          head_branch: run.head_branch,
          conclusion: run.conclusion,
          completed_at: resolveWorkflowRunCompletedAt(
            run.status,
            run.completed_at,
            run.github_updated_at,
          ),
        },
        errorEvidence: Array.isArray(previous.evidence)
          ? previous.evidence.filter((item): item is string =>
            typeof item === "string"
          )
          : [],
      }, createInstallationToken);
      const fixValidation = validateFixPlan({
        category: String(previous.category ?? "unknown"),
        cause: String(previous.cause ?? ""),
        fix_steps: Array.isArray(previous.fix_steps)
          ? previous.fix_steps.filter((item): item is string =>
            typeof item === "string"
          )
          : [],
        evidence: Array.isArray(previous.evidence)
          ? previous.evidence.filter((item): item is string =>
            typeof item === "string"
          )
          : [],
        confidence:
          previous.confidence === "high" || previous.confidence === "medium"
            ? previous.confidence
            : "low",
      }, logText);
      const { data: validationSaved, error: validationSaveError } =
        await context.admin
          .from("failure_analyses")
          .update({ fix_validation: fixValidation })
          .eq("id", previous.id)
          .eq("team_id", teamId)
          .select("id")
          .maybeSingle();
      if (validationSaveError || !validationSaved) {
        console.warn("Fix validation persistence failed", {
          runId,
          error_name: validationSaveError?.name ?? "ROW_NOT_UPDATED",
        });
      }
      const troubleshootingMemory = await updateTroubleshootingMemory({
        admin: context.admin,
        teamId,
        repositoryId: Number(run.github_repo_id),
        analysisId: String(previous.id),
        runId,
        category: String(previous.category ?? "unknown"),
        rootCause: String(previous.cause ?? ""),
        safeFixSteps: fixValidation.review_required_steps,
        verifiedEvidence: fixValidation.evidence_verified,
      });
      return jsonResponse(request, {
        ok: true,
        reused: true,
        analysis: { ...previous, fix_validation: fixValidation },
        fix_validation: fixValidation,
        fix_validation_persisted: !validationSaveError &&
          Boolean(validationSaved),
        troubleshooting_memory: troubleshootingMemory,
        root_cause_comparison: rootCauseComparison,
      });
    }

    const { data: quotaClaimed, error: quotaError } = await context.admin.rpc(
      "claim_team_ai_analysis",
      {
        p_team_id: teamId,
      },
    );
    if (quotaError) {
      throw new HttpError(
        500,
        "ANALYSIS_USAGE_CLAIM_FAILED",
        "The team's failure-analysis allowance could not be reserved.",
      );
    }
    if (quotaClaimed !== true) {
      throw new HttpError(
        429,
        "ANALYSIS_DAILY_CAP_REACHED",
        "This team has reached its daily failure-analysis limit.",
      );
    }

    // Deterministic rules remain the default. Only unclassified failures are
    // sent to configured providers, in the documented self-hosted-first order.
    // The inference service validates model output against these redacted logs.
    const ruleAnalysis = analyzeLogsWithRules(logText);
    const providerAnalysis = ruleAnalysis.category === "unknown"
      ? await new InferenceService([
        new OpenAICompatibleProvider(),
        new CloudflareWorkersAIProvider(),
      ]).analyze(logText)
      : null;
    const analysis = providerAnalysis?.analysis ?? ruleAnalysis;
    const model = providerAnalysis?.model ?? "rules-v1";
    const rootCauseComparison = await buildRootCauseComparison({
      admin: context.admin,
      installationId,
      repository: repository.full_name,
      teamId,
      currentRun: {
        github_run_id: runId,
        github_repo_id: Number(run.github_repo_id),
        workflow_name: String(run.workflow_name),
        head_sha: run.head_sha,
        head_branch: run.head_branch,
        conclusion: run.conclusion,
        completed_at: run.completed_at,
      },
      errorEvidence: analysis.evidence,
    }, createInstallationToken);
    const fixValidation = validateFixPlan(analysis, logText);
    const tokensIn: number | null = null;
    const tokensOut: number | null = null;
    const { data: saved, error: saveError } = await context.admin.from(
      "failure_analyses",
    ).insert({
      team_id: teamId,
      github_run_id: runId,
      github_job_id: jobId,
      signature,
      status: "done",
      category: analysis.category,
      cause: analysis.cause,
      fix_steps: analysis.fix_steps,
      evidence: analysis.evidence,
      fix_validation: fixValidation,
      confidence: analysis.confidence,
      model,
      prompt_version: ANALYSIS_RULESET_VERSION,
      tokens_in: Number.isSafeInteger(tokensIn) && (tokensIn ?? -1) >= 0
        ? tokensIn
        : null,
      tokens_out: Number.isSafeInteger(tokensOut) && (tokensOut ?? -1) >= 0
        ? tokensOut
        : null,
      completed_at: new Date().toISOString(),
    }).select(
      "id,category,cause,fix_steps,evidence,confidence,model,created_at,fix_validation",
    ).single();

    if (saveError || !saved) {
      throw new HttpError(
        500,
        "ANALYSIS_SAVE_FAILED",
        "The analysis result could not be saved.",
      );
    }

    const troubleshootingMemory = await updateTroubleshootingMemory({
      admin: context.admin,
      teamId,
      repositoryId: Number(run.github_repo_id),
      analysisId: String(saved.id),
      runId,
      category: analysis.category,
      rootCause: analysis.cause,
      safeFixSteps: fixValidation.review_required_steps,
      verifiedEvidence: fixValidation.evidence_verified,
    });

    await writeAudit(
      context.admin,
      teamId,
      context.user.id,
      "ai.failure_analysis.completed",
      {
        analysis_id: saved.id,
        github_run_id: runId,
        confidence: analysis.confidence,
      },
    );

    return jsonResponse(
      request,
      {
        ok: true,
        reused: false,
        analysis: saved,
        fix_validation: fixValidation,
        fix_validation_persisted: true,
        troubleshooting_memory: troubleshootingMemory,
        root_cause_comparison: rootCauseComparison,
      },
      201,
    );
  } catch (error) {
    return handleError(request, error);
  }
});
