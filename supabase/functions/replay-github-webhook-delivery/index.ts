import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";
import { requireAuth, requireTeamRole } from "../_shared/auth.ts";
import {
  findGithubAppWebhookDeliveryId,
  redeliverGithubAppWebhookDelivery,
} from "../_shared/github.ts";
import { getWebhookReplayEligibility } from "../_shared/webhook-replay.ts";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function replayErrorStatus(code: string): number {
  switch (code) {
    case "INVALID_REQUEST":
      return 400;
    case "FORBIDDEN":
    case "WORKSPACE_MISMATCH":
      return 403;
    case "DELIVERY_NOT_FOUND":
      return 404;
    case "DELIVERY_EXPIRED":
      return 410;
    case "MAX_ATTEMPTS_REACHED":
      return 429;
    case "INSTALLATION_NOT_MAPPED":
    case "DELIVERY_ALREADY_PROCESSED":
    case "DELIVERY_DEAD_LETTERED":
    case "DELIVERY_NOT_RETRYABLE":
    case "IDEMPOTENCY_KEY_REUSED":
    case "REPLAY_ALREADY_REQUESTED":
      return 409;
    default:
      return 500;
  }
}

Deno.serve(async (request: Request) => {
  const options = preflight(request);
  if (options) return options;

  try {
    assertAllowedOrigin(request);
    const context = await requireAuth(request);

    if (request.method === "GET") {
      const url = new URL(request.url);
      const teamId = url.searchParams.get("team_id") ?? "";
      const requestId = url.searchParams.get("request_id") ?? "";
      if (!UUID_PATTERN.test(teamId) || !UUID_PATTERN.test(requestId)) {
        throw new HttpError(
          400,
          "INVALID_STATUS_QUERY",
          "Valid workspace and replay request IDs are required.",
        );
      }
      await requireTeamRole(context, teamId);
      const { data: replayRequest, error: replayStatusError } = await context
        .admin
        .from("webhook_replay_requests")
        .select(
          "id,delivery_id,attempt_number,status,github_delivery_id,last_error,created_at,updated_at",
        )
        .eq("id", requestId)
        .eq("team_id", teamId)
        .maybeSingle();
      if (replayStatusError) {
        throw new HttpError(
          500,
          "REPLAY_STATUS_LOOKUP_FAILED",
          "The webhook replay status could not be loaded.",
        );
      }
      if (!replayRequest) {
        throw new HttpError(
          404,
          "REPLAY_REQUEST_NOT_FOUND",
          "The replay request was not found.",
        );
      }
      return jsonResponse(
        request,
        { ok: true, replay_request: replayRequest },
        200,
      );
    }

    if (request.method !== "POST") {
      throw new HttpError(
        405,
        "METHOD_NOT_ALLOWED",
        "Use GET to inspect status or POST to request a replay.",
      );
    }

    const body = await readJsonObject(request);
    const teamId = typeof body.team_id === "string" ? body.team_id : "";
    const deliveryId = typeof body.delivery_id === "string"
      ? body.delivery_id
      : "";
    const idempotencyKey = typeof body.idempotency_key === "string"
      ? body.idempotency_key
      : "";

    if (!UUID_PATTERN.test(teamId)) {
      throw new HttpError(
        400,
        "INVALID_TEAM_ID",
        "A valid workspace ID is required.",
      );
    }
    if (!UUID_PATTERN.test(deliveryId)) {
      throw new HttpError(
        400,
        "INVALID_DELIVERY_ID",
        "A valid GitHub delivery ID is required.",
      );
    }
    if (!UUID_PATTERN.test(idempotencyKey)) {
      throw new HttpError(
        400,
        "INVALID_IDEMPOTENCY_KEY",
        "A UUID idempotency key is required.",
      );
    }

    await requireTeamRole(context, teamId);

    const { data: priorRequest, error: priorRequestError } = await context.admin
      .from("webhook_replay_requests")
      .select("id,delivery_id,team_id,requested_by,attempt_number,status")
      .eq("idempotency_key", idempotencyKey)
      .maybeSingle();
    if (priorRequestError) {
      throw new HttpError(
        500,
        "REPLAY_IDEMPOTENCY_LOOKUP_FAILED",
        "The replay request could not be verified.",
      );
    }
    if (priorRequest) {
      if (
        priorRequest.delivery_id !== deliveryId ||
        priorRequest.team_id !== teamId ||
        priorRequest.requested_by !== context.user.id
      ) {
        throw new HttpError(
          409,
          "IDEMPOTENCY_KEY_REUSED",
          "This idempotency key belongs to a different replay request.",
        );
      }
      return jsonResponse(request, {
        ok: true,
        idempotent: true,
        request_id: priorRequest.id,
        delivery_id: deliveryId,
        attempt_number: priorRequest.attempt_number,
        status: priorRequest.status,
      }, 202);
    }

    const { data: event, error: eventError } = await context.admin
      .from("webhook_events")
      .select(
        "delivery_id,event_type,installation_id,status,attempts,last_error,received_at,dead",
      )
      .eq("delivery_id", deliveryId)
      .maybeSingle();

    if (eventError) {
      throw new HttpError(
        500,
        "WEBHOOK_LOOKUP_FAILED",
        "Webhook delivery status could not be loaded.",
      );
    }
    if (!event) {
      throw new HttpError(
        404,
        "DELIVERY_NOT_FOUND",
        "The webhook delivery was not found.",
      );
    }
    const eligibility = getWebhookReplayEligibility(event, Date.now());
    if (!eligibility.ok) {
      const messages: Record<string, string> = {
        DELIVERY_ALREADY_PROCESSED:
          "This webhook delivery has already been processed.",
        DELIVERY_DEAD_LETTERED:
          "This webhook delivery is dead-lettered and cannot be replayed.",
        DELIVERY_NOT_RETRYABLE:
          "This webhook delivery is not eligible for replay.",
        DELIVERY_EXPIRED: "GitHub's webhook redelivery window has expired.",
        MAX_ATTEMPTS_REACHED:
          "This webhook delivery has reached its retry limit.",
        INSTALLATION_NOT_MAPPED:
          "Connect the GitHub installation before replaying this delivery.",
      };
      throw new HttpError(
        replayErrorStatus(eligibility.code),
        eligibility.code,
        messages[eligibility.code] ??
          "The webhook delivery is not eligible for replay.",
      );
    }

    const { data: installation, error: installationError } = await context.admin
      .from("github_installations")
      .select("team_id")
      .eq("installation_id", event.installation_id)
      .is("deleted_at", null)
      .is("suspended_at", null)
      .maybeSingle();

    if (installationError) {
      throw new HttpError(
        500,
        "INSTALLATION_LOOKUP_FAILED",
        "GitHub installation ownership could not be verified.",
      );
    }
    if (!installation) {
      throw new HttpError(
        409,
        "INSTALLATION_NOT_MAPPED",
        "Connect the GitHub installation before replaying this delivery.",
      );
    }
    if (installation.team_id !== teamId) {
      throw new HttpError(
        403,
        "WORKSPACE_MISMATCH",
        "This delivery belongs to a different workspace.",
      );
    }

    // Resolve GitHub's numeric delivery ID before claiming the replay request.
    // This keeps failed lookups from consuming an idempotency claim.
    const githubDeliveryId = await findGithubAppWebhookDeliveryId(
      deliveryId,
      event.received_at,
    );

    const { data: claimData, error: claimError } = await context.admin.rpc(
      "claim_webhook_replay",
      {
        p_delivery_id: deliveryId,
        p_team_id: teamId,
        p_requested_by: context.user.id,
        p_idempotency_key: idempotencyKey,
      },
    );

    if (claimError) {
      console.error("Webhook replay claim failed", { code: claimError.code });
      throw new HttpError(
        500,
        "REPLAY_CLAIM_FAILED",
        "The replay request could not be recorded.",
      );
    }

    const claim = typeof claimData === "object" && claimData !== null
      ? claimData as Record<string, unknown>
      : {};
    if (claim.ok !== true) {
      const code = typeof claim.code === "string"
        ? claim.code
        : "REPLAY_CLAIM_FAILED";
      throw new HttpError(
        replayErrorStatus(code),
        code,
        "The webhook delivery is not eligible for replay.",
      );
    }

    const requestId = typeof claim.request_id === "string"
      ? claim.request_id
      : "";
    const attemptNumber = Number(claim.attempt_number ?? 0);
    if (!requestId) {
      throw new HttpError(
        500,
        "REPLAY_REQUEST_ID_MISSING",
        "The replay request could not be identified.",
      );
    }

    if (claim.idempotent === true) {
      return jsonResponse(request, {
        ok: true,
        idempotent: true,
        request_id: requestId,
        delivery_id: deliveryId,
        attempt_number: attemptNumber,
        status: claim.status ?? "requested",
      }, 202);
    }

    try {
      await redeliverGithubAppWebhookDelivery(githubDeliveryId);
    } catch (redeliveryError) {
      const code = redeliveryError instanceof HttpError
        ? redeliveryError.code
        : "GITHUB_REDELIVERY_REQUEST_FAILED";
      const { error: statusError } = await context.admin
        .from("webhook_replay_requests")
        .update({
          status: "failed",
          last_error: code,
          updated_at: new Date().toISOString(),
        })
        .eq("id", requestId);
      if (statusError) {
        console.error("Webhook replay failure status could not be persisted", {
          requestId,
          code: statusError.code,
        });
      }
      throw redeliveryError instanceof HttpError
        ? redeliveryError
        : new HttpError(
          502,
          code,
          "GitHub did not accept the webhook redelivery request.",
        );
    }

    const { error: acceptedStatusError } = await context.admin
      .from("webhook_replay_requests")
      .update({
        status: "accepted",
        github_delivery_id: githubDeliveryId,
        updated_at: new Date().toISOString(),
      })
      .eq("id", requestId);

    if (acceptedStatusError) {
      // GitHub accepted the redelivery and the request row is already durable
      // in "requested" state; do not falsely claim the status update succeeded.
      console.error("Webhook replay accepted but status update failed", {
        requestId,
        code: acceptedStatusError.code,
      });
      return jsonResponse(request, {
        ok: true,
        request_id: requestId,
        delivery_id: deliveryId,
        attempt_number: attemptNumber,
        status: "requested",
        status_persisted: false,
      }, 202);
    }

    return jsonResponse(request, {
      ok: true,
      request_id: requestId,
      delivery_id: deliveryId,
      event_type: event.event_type,
      attempt_number: attemptNumber,
      status: "accepted",
      status_persisted: true,
    }, 202);
  } catch (error) {
    return handleError(request, error);
  }
});
