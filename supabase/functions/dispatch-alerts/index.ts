import {
  createAdminClient,
  requireAuth,
  requireTeamRole,
  writeAudit,
} from "../_shared/auth.ts";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail } from "../_shared/email.ts";
import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";
import { constantTimeEqual, sha256Hex } from "../_shared/security.ts";
import { persistAlertDelivery } from "../_shared/alert-delivery.ts";
import { getAlertMissionCopy } from "../_shared/mission-messages.ts";
import { sendTeamPushNotifications } from "../_shared/web-push.ts";
import {
  getRecoveryFailureRunIds,
  hasDeliveredFailureToChannel,
  isSupersededByLaterSuccess,
} from "../_shared/alert-recovery.ts";
import {
  getAlertExpiryCutoff,
  getDueWorkspacePageDecision,
  getUniqueDueTeamIds,
  isScheduledDispatchHealthy,
} from "../_shared/alert-scheduler.ts";

const MAX_ATTEMPTS = 5;
const STALE_CLAIM_MS = 5 * 60 * 1000;

function isValidTeamId(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
    .test(value);
}

function dueAlertFilter(now = Date.now()): string {
  const staleBefore = new Date(now - STALE_CLAIM_MS).toISOString();
  return [
    "status.eq.pending",
    "and(status.eq.failed,attempt_count.lt." + MAX_ATTEMPTS + ")",
    "and(status.eq.processing,claimed_at.lt." + staleBefore +
    ",attempt_count.lt." + MAX_ATTEMPTS + ")",
    "and(status.eq.processing,claimed_at.lt." + staleBefore +
    ",attempt_count.gte." + MAX_ATTEMPTS + ")",
    "and(status.eq.sending,provider_started_at.lt." + staleBefore + ")",
  ].join(",");
}

function hasSchedulerAuthorization(request: Request): boolean {
  const expected = Deno.env.get("ALERT_SCHEDULER_SECRET")?.trim() ?? "";
  const provided = request.headers.get("x-scheduler-secret") ?? "";
  return expected.length >= 32 && constantTimeEqual(expected, provided);
}

type DispatchSummary = {
  processed: number;
  sent: number;
  failed: number;
  expired: number;
};

async function dispatchTeamAlerts(
  admin: SupabaseClient,
  teamId: string,
): Promise<DispatchSummary> {
  const staleSendingBefore = new Date(Date.now() - STALE_CLAIM_MS)
    .toISOString();
  const { error: exhaustedClaimError } = await admin
    .from("alerts_sent")
    .update({
      status: "failed",
      failure_code: "MAX_ATTEMPTS_REACHED",
    })
    .eq("team_id", teamId)
    .eq("status", "processing")
    .lt("claimed_at", staleSendingBefore)
    .gte("attempt_count", MAX_ATTEMPTS);
  if (exhaustedClaimError) {
    throw new HttpError(
      500,
      "ALERT_CLAIM_RECONCILIATION_FAILED",
      "Exhausted alert claims could not be reconciled.",
    );
  }
  const { error: staleSendingError } = await admin
    .from("alerts_sent")
    .update({
      status: "delivery_unknown",
      failure_code: "DELIVERY_OUTCOME_UNKNOWN",
    })
    .eq("team_id", teamId)
    .eq("status", "sending")
    .lt("provider_started_at", staleSendingBefore);
  if (staleSendingError) {
    throw new HttpError(
      500,
      "ALERT_DELIVERY_RECONCILIATION_FAILED",
      "Unconfirmed alert deliveries could not be reconciled.",
    );
  }

  // Expire only alerts that never entered provider delivery. Keep the rows as
  // skipped audit history; never delete them or retry an ambiguous sending row.
  const expiryCutoff = getAlertExpiryCutoff();
  const { count: expiredQueuedCount, error: expiredQueuedError } = await admin
    .from("alerts_sent")
    .update({
      status: "skipped",
      failure_code: "ALERT_EXPIRED_STALE",
    }, { count: "exact" })
    .eq("team_id", teamId)
    .in("status", ["pending", "failed"])
    .lt("created_at", expiryCutoff);
  if (expiredQueuedError) {
    throw new HttpError(
      500,
      "ALERT_EXPIRY_RECONCILIATION_FAILED",
      "Stale queued alerts could not be safely expired.",
    );
  }

  // A processing claim is eligible for expiry only after its claim itself is
  // stale. A currently active worker is therefore never invalidated.
  const { count: expiredClaimCount, error: expiredClaimError } = await admin
    .from("alerts_sent")
    .update({
      status: "skipped",
      failure_code: "ALERT_EXPIRED_STALE",
    }, { count: "exact" })
    .eq("team_id", teamId)
    .eq("status", "processing")
    .lt("created_at", expiryCutoff)
    .lt("claimed_at", staleSendingBefore);
  if (expiredClaimError) {
    throw new HttpError(
      500,
      "ALERT_EXPIRY_RECONCILIATION_FAILED",
      "Stale alert claims could not be safely expired.",
    );
  }
  const expired = (expiredQueuedCount ?? 0) + (expiredClaimCount ?? 0);

  const { data: pending, error } = await admin
    .from("alerts_sent")
    .select(
      "id,team_id,channel_id,github_run_id,kind,dedupe_key,status,attempt_count",
    )
    .eq("team_id", teamId)
    .lte("available_at", new Date().toISOString())
    .or(dueAlertFilter())
    .order("created_at", { ascending: true })
    .limit(25);

  if (error) {
    throw new HttpError(
      500,
      "ALERT_QUEUE_LOOKUP_FAILED",
      "Pending alerts could not be loaded.",
    );
  }

  let sent = 0;
  let failed = 0;
  for (const alert of pending ?? []) {
    const attemptedAt = new Date().toISOString();
    const nextAttempt = Number(alert.attempt_count ?? 0) + 1;
    const { data: claim, error: claimError } = await admin
      .from("alerts_sent")
      .update({
        status: "processing",
        attempt_count: nextAttempt,
        claimed_at: attemptedAt,
        attempted_at: attemptedAt,
        provider_started_at: null,
      })
      .eq("id", alert.id)
      .eq("team_id", teamId)
      .eq("status", alert.status)
      .eq("attempt_count", alert.attempt_count ?? 0)
      .select("id")
      .maybeSingle();

    if (claimError) {
      failed += 1;
      continue;
    }
    if (!claim) continue;

    let providerCallStarted = false;
    try {
      const [
        { data: channel, error: channelError },
        { data: run, error: runError },
      ] = await Promise.all([
        admin.from("alert_channels")
          .select("id,channel_type,target,verified_at")
          .eq("id", alert.channel_id)
          .eq("team_id", teamId)
          .maybeSingle(),
        admin.from("workflow_runs")
          .select(
            "github_run_id,github_repo_id,workflow_name,head_branch,conclusion,completed_at,run_attempt,html_url",
          )
          .eq("github_run_id", alert.github_run_id)
          .eq("team_id", teamId)
          .maybeSingle(),
      ]);

      if (
        channelError || runError || !channel || !run || !channel.verified_at
      ) {
        throw new Error(
          "Alert channel or workflow run is no longer available.",
        );
      }

      const skipClaimedAlert = async (failureCode: string): Promise<void> => {
        const { error: skipError } = await admin
          .from("alerts_sent")
          .update({ status: "skipped", failure_code: failureCode })
          .eq("id", alert.id)
          .eq("team_id", teamId)
          .eq("status", "processing")
          .eq("attempt_count", nextAttempt);
        if (skipError) {
          throw new Error("Obsolete alert could not be safely suppressed.");
        }
        // A concurrent state transition already made this alert ineligible.
      };

      if (alert.kind === "failure" && run.completed_at) {
        let laterRunQuery = admin
          .from("workflow_runs")
          .select("github_run_id,conclusion")
          .eq("team_id", teamId)
          .eq("github_repo_id", run.github_repo_id)
          .eq("workflow_name", run.workflow_name)
          .eq("status", "completed")
          .eq("conclusion", "success")
          .gt("completed_at", run.completed_at)
          .neq("github_run_id", run.github_run_id)
          .order("completed_at", { ascending: false })
          .limit(1);
        laterRunQuery = run.head_branch === null
          ? laterRunQuery.is("head_branch", null)
          : laterRunQuery.eq("head_branch", run.head_branch);
        const { data: laterRuns, error: laterRunError } = await laterRunQuery;
        if (laterRunError) {
          throw new Error("Later workflow state could not be checked.");
        }
        if (
          isSupersededByLaterSuccess(
            Number(run.github_run_id),
            laterRuns?.[0] ?? null,
          )
        ) {
          await skipClaimedAlert("SUPERSEDED_BY_RECOVERY");
          continue;
        }
      }

      if (alert.kind === "recovered") {
        if (!run.completed_at) {
          await skipClaimedAlert("RECOVERY_WITHOUT_COMPLETION_TIMESTAMP");
          continue;
        }
        let previousSuccessQuery = admin
          .from("workflow_runs")
          .select("completed_at")
          .eq("team_id", teamId)
          .eq("github_repo_id", run.github_repo_id)
          .eq("workflow_name", run.workflow_name)
          .eq("status", "completed")
          .eq("conclusion", "success")
          .lt("completed_at", run.completed_at)
          .neq("github_run_id", run.github_run_id)
          .order("completed_at", { ascending: false })
          .limit(1);
        previousSuccessQuery = run.head_branch === null
          ? previousSuccessQuery.is("head_branch", null)
          : previousSuccessQuery.eq("head_branch", run.head_branch);
        const { data: previousSuccesses, error: previousSuccessError } =
          await previousSuccessQuery;
        if (previousSuccessError) {
          throw new Error(
            "Previous successful workflow state could not be checked.",
          );
        }

        let previousFailureQuery = admin
          .from("workflow_runs")
          .select("github_run_id,conclusion")
          .eq("team_id", teamId)
          .eq("github_repo_id", run.github_repo_id)
          .eq("workflow_name", run.workflow_name)
          .eq("status", "completed")
          .eq("conclusion", "failure")
          .lt("completed_at", run.completed_at)
          .neq("github_run_id", run.github_run_id)
          .order("completed_at", { ascending: false })
          .limit(1);
        if (previousSuccesses?.[0]?.completed_at) {
          previousFailureQuery = previousFailureQuery.gt(
            "completed_at",
            previousSuccesses[0].completed_at,
          );
        }
        previousFailureQuery = run.head_branch === null
          ? previousFailureQuery.is("head_branch", null)
          : previousFailureQuery.eq("head_branch", run.head_branch);
        const { data: previousFailures, error: previousFailureError } =
          await previousFailureQuery;
        if (previousFailureError) {
          throw new Error(
            "Previous failed workflow state could not be checked.",
          );
        }

        const { data: previousAttempts, error: previousAttemptsError } =
          await admin
            .from("workflow_run_attempts")
            .select("run_attempt,conclusion")
            .eq("team_id", teamId)
            .eq("github_run_id", run.github_run_id)
            .lt("run_attempt", Number(run.run_attempt ?? 1));
        if (previousAttemptsError) {
          throw new Error("Workflow retry history could not be checked.");
        }

        const failureRunIds = getRecoveryFailureRunIds(
          Number(run.github_run_id),
          previousFailures?.[0] ?? null,
          previousAttempts ?? [],
        );
        if (failureRunIds.length === 0) {
          await skipClaimedAlert("RECOVERY_WITHOUT_PRIOR_FAILURE");
          continue;
        }

        const { data: failureDeliveries, error: failureDeliveryError } =
          await admin
            .from("alerts_sent")
            .select("channel_id,status")
            .eq("team_id", teamId)
            .eq("kind", "failure")
            .in("github_run_id", failureRunIds);
        if (failureDeliveryError) {
          throw new Error("Previous failure delivery could not be checked.");
        }
        if (
          !hasDeliveredFailureToChannel(
            failureDeliveries ?? [],
            channel.id,
          )
        ) {
          await skipClaimedAlert("RECOVERY_WITHOUT_DELIVERED_FAILURE");
          continue;
        }

        const { data: currentRules, error: currentRulesError } = await admin
          .from("alert_rules")
          .select("notify_recovered")
          .eq("team_id", teamId)
          .maybeSingle();
        if (currentRulesError) {
          throw new Error(
            "Current recovery notification preference is unavailable.",
          );
        }
        if (currentRules?.notify_recovered === false) {
          await skipClaimedAlert("RECOVERY_NOTIFICATIONS_DISABLED");
          continue;
        }
      }

      const { data: repository, error: repositoryError } = await admin
        .from("team_repositories")
        .select("full_name")
        .eq("github_repo_id", run.github_repo_id)
        .eq("team_id", teamId)
        .maybeSingle();
      if (repositoryError || !repository) {
        throw new Error("Repository details are unavailable.");
      }

      const missionCopy = getAlertMissionCopy(
        alert.kind,
        Number(run.github_run_id),
      );
      const summary = [
        missionCopy,
        "",
        "DevOps Insight AI alert",
        "Repository: " + repository.full_name,
        "Workflow run: " + run.github_run_id,
        "Branch: " + String(run.head_branch ?? "unknown"),
        "Result: " + String(run.conclusion ?? "unknown"),
        "Event: " + alert.kind,
        run.html_url ? "Open run: " + run.html_url : "",
      ].filter(Boolean).join("\n");

      if (channel.channel_type !== "email") {
        throw new Error(
          "Unsupported alert channel. Email is the only enabled provider.",
        );
      }
      if (
        !Deno.env.get("RESEND_API_KEY")?.trim() ||
        !Deno.env.get("EMAIL_FROM")?.trim()
      ) {
        throw new Error("Email alert provider is not configured.");
      }

      const { data: sendingClaim, error: sendingError } = await admin
        .from("alerts_sent")
        .update({
          status: "sending",
          provider_started_at: new Date().toISOString(),
        })
        .eq("id", alert.id)
        .eq("team_id", teamId)
        .eq("status", "processing")
        .eq("attempt_count", nextAttempt)
        .select("id")
        .maybeSingle();
      if (sendingError || !sendingClaim) {
        // A concurrent flaky-run reconciliation may have changed this row to skipped.
        continue;
      }

      let providerMessageId = "accepted";
      providerCallStarted = true;
      if (channel.channel_type === "email") {
        providerMessageId = await sendEmail(
          channel.target,
          "DevOps Insight AI: " + missionCopy,
          '<pre style="white-space:pre-wrap;font-family:Arial,sans-serif">' +
            escapeHtml(summary) +
            "</pre>",
          await sha256Hex(alert.dedupe_key),
        );
      }

      // Browser push is a best-effort companion to the verified email alert.
      // A push-provider outage must never turn a successful email into a retry.
      try {
        const pushResult = await sendTeamPushNotifications(admin, teamId, {
          title: "DevOps Insight AI: " + missionCopy,
          body: repository.full_name + " · " +
            String(run.workflow_name ?? "Workflow") + " · " +
            String(run.conclusion ?? alert.kind),
          url: "/workflow-runs",
          tag: "devops-alert-" + String(alert.id),
        });
        if (pushResult.attempted > 0) {
          console.info("Team background notification delivery", {
            team_id: teamId,
            attempted: pushResult.attempted,
            delivered: pushResult.delivered,
            expired_removed: pushResult.removed,
          });
        }
      } catch (pushError) {
        console.warn("Background notification delivery did not complete", {
          team_id: teamId,
          error_name: pushError instanceof Error
            ? pushError.name
            : "UnknownError",
        });
      }

      const deliveryOutcome = await persistAlertDelivery(
        () =>
          admin.from("alerts_sent")
            .update({
              status: "sent",
              attempted_at: attemptedAt,
              sent_at: new Date().toISOString(),
              provider_message_id: providerMessageId,
              failure_code: null,
            })
            .eq("id", alert.id)
            .eq("team_id", teamId)
            .eq("status", "sending")
            .eq("attempt_count", nextAttempt)
            .select("id")
            .maybeSingle(),
        () =>
          admin.from("alerts_sent")
            .update({
              status: "delivery_unknown",
              failure_code: "DELIVERY_OUTCOME_UNKNOWN",
            })
            .eq("id", alert.id)
            .eq("team_id", teamId)
            .eq("status", "sending")
            .eq("attempt_count", nextAttempt),
        (unknownError) => {
          console.error("Could not persist unknown alert delivery outcome", {
            alertId: alert.id,
            code: (unknownError as { code?: string }).code,
          });
        },
      );

      if (deliveryOutcome !== "sent") {
        failed += 1;
        continue;
      }
      sent += 1;
    } catch {
      if (providerCallStarted) {
        // A timeout or DB failure after
        // the provider call may mean the message was accepted; never auto-retry.
        await admin.from("alerts_sent").update({
          status: "delivery_unknown",
          attempted_at: attemptedAt,
          failure_code: "DELIVERY_OUTCOME_UNKNOWN",
        }).eq("id", alert.id)
          .eq("team_id", teamId)
          .eq("status", "sending")
          .eq("attempt_count", nextAttempt);
      } else {
        await admin.from("alerts_sent").update({
          status: "failed",
          attempted_at: attemptedAt,
          failure_code: nextAttempt >= MAX_ATTEMPTS
            ? "MAX_ATTEMPTS_REACHED"
            : "PROVIDER_NOT_ATTEMPTED",
        }).eq("id", alert.id)
          .eq("team_id", teamId)
          .eq("status", "processing")
          .eq("attempt_count", nextAttempt);
      }
      failed += 1;
    }
  }

  return { processed: (pending ?? []).length, sent, failed, expired };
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

    const body = await readJsonObject(request);

    if (hasSchedulerAuthorization(request)) {
      if (body.mode !== "all") {
        throw new HttpError(
          400,
          "INVALID_SCHEDULER_MODE",
          "The scheduler must request mode=all.",
        );
      }

      const admin = createAdminClient();
      const teamIdSet = new Set<string>();
      const pageSize = 1000;
      const maxPages = 50;
      let inventoryComplete = false;

      for (let page = 1; page <= maxPages; page += 1) {
        const offset = (page - 1) * pageSize;
        const { data: dueRows, error } = await admin
          .from("alerts_sent")
          .select("team_id")
          .or(dueAlertFilter())
          .order("team_id", { ascending: true })
          .order("id", { ascending: true })
          .range(offset, offset + pageSize - 1);

        if (error) {
          throw new HttpError(
            500,
            "ALERT_SCHEDULER_LOOKUP_FAILED",
            "Due alert workspaces could not be listed.",
          );
        }

        for (const teamId of getUniqueDueTeamIds(dueRows ?? [])) {
          if (isValidTeamId(teamId)) teamIdSet.add(teamId);
        }

        const pageDecision = getDueWorkspacePageDecision(
          page,
          dueRows?.length ?? 0,
          pageSize,
          maxPages,
        );
        if (pageDecision === "page_limit") {
          throw new HttpError(
            503,
            "ALERT_SCHEDULER_PAGE_LIMIT",
            "The due alert inventory exceeded the safe scheduler page limit.",
          );
        }
        if (pageDecision === "complete") {
          inventoryComplete = true;
          break;
        }
      }

      if (!inventoryComplete) {
        throw new HttpError(
          503,
          "ALERT_SCHEDULER_INVENTORY_INCOMPLETE",
          "The due alert workspace inventory could not be completed safely.",
        );
      }

      const teamIds = [...teamIdSet];
      const total: DispatchSummary = {
        processed: 0,
        sent: 0,
        failed: 0,
        expired: 0,
      };
      const teamErrors: string[] = [];
      for (const teamId of teamIds) {
        try {
          const result = await dispatchTeamAlerts(admin, teamId);
          total.processed += result.processed;
          total.sent += result.sent;
          total.failed += result.failed;
          total.expired += result.expired;
        } catch {
          teamErrors.push(teamId);
        }
      }

      return jsonResponse(request, {
        ok: isScheduledDispatchHealthy(teamErrors.length, total.failed),
        mode: "scheduled",
        workspace_count: teamIds.length,
        ...total,
        workspace_errors: teamErrors.length,
      });
    }

    const context = await requireAuth(request);
    const teamId = typeof body.team_id === "string" ? body.team_id : "";
    if (!isValidTeamId(teamId)) {
      throw new HttpError(
        400,
        "INVALID_TEAM_ID",
        "A valid team ID is required.",
      );
    }
    await requireTeamRole(context, teamId);
    const result = await dispatchTeamAlerts(context.admin, teamId);
    await writeAudit(
      context.admin,
      teamId,
      context.user.id,
      "alerts.dispatch_requested",
      result,
    );

    return jsonResponse(request, { ok: true, ...result });
  } catch (error) {
    return handleError(request, error);
  }
});

function escapeHtml(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(
    ">",
    "&gt;",
  ).replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
