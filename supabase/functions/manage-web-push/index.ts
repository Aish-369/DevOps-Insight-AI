import { requireAuth } from "../_shared/auth.ts";
import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";

function requiredString(
  value: unknown,
  name: string,
  maxLength: number,
): string {
  if (
    typeof value !== "string" || value.length < 1 ||
    value.length > maxLength
  ) {
    throw new HttpError(
      400,
      "INVALID_REQUEST",
      `The ${name} value is invalid.`,
    );
  }
  return value;
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new HttpError(
      400,
      "INVALID_SUBSCRIPTION",
      "The push subscription is invalid.",
    );
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

function isSupportedPushHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return host === "fcm.googleapis.com" ||
    host === "updates.push.services.mozilla.com" ||
    host.endsWith(".notify.windows.com") ||
    host === "notify.windows.com" ||
    host === "web.push.apple.com";
}

async function assertTeamMember(
  admin: Awaited<ReturnType<typeof requireAuth>>["admin"],
  teamId: string,
  userId: string,
): Promise<void> {
  const { data, error } = await admin
    .from("team_members")
    .select("team_id")
    .eq("team_id", teamId)
    .eq("user_id", userId)
    .maybeSingle();

  if (error) {
    throw new HttpError(
      500,
      "MEMBERSHIP_LOOKUP_FAILED",
      "Workspace access could not be verified.",
    );
  }
  if (!data) {
    throw new HttpError(
      403,
      "TEAM_ACCESS_DENIED",
      "You are not a member of this workspace.",
    );
  }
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
        "Use POST for this endpoint.",
      );
    }

    const context = await requireAuth(request);
    const body = await readJsonObject(request);
    const action = requiredString(body.action, "action", 16);

    if (action === "config") {
      const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim() ?? "";
      const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim() ?? "";
      const subject = Deno.env.get("VAPID_SUBJECT")?.trim() ?? "";
      if (
        !/^[A-Za-z0-9_-]{80,100}$/.test(publicKey) ||
        !/^[A-Za-z0-9_-]{40,50}$/.test(privateKey) ||
        !/^(mailto:|https:\/\/).+/.test(subject)
      ) {
        throw new HttpError(
          503,
          "PUSH_NOT_CONFIGURED",
          "Background notifications are not configured yet.",
        );
      }
      return jsonResponse(request, { ok: true, public_key: publicKey });
    }

    const teamId = requiredString(body.team_id, "team_id", 36);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(teamId)
    ) {
      throw new HttpError(
        400,
        "INVALID_TEAM",
        "The workspace identifier is invalid.",
      );
    }
    await assertTeamMember(context.admin, teamId, context.user.id);

    if (action === "status") {
      const { data, error } = await context.admin
        .from("web_push_subscriptions")
        .select("id,created_at")
        .eq("team_id", teamId)
        .eq("user_id", context.user.id);
      if (error) {
        throw new HttpError(
          500,
          "PUSH_STATUS_FAILED",
          "Notification settings could not be loaded.",
        );
      }
      return jsonResponse(request, {
        ok: true,
        subscribed: (data ?? []).length > 0,
        count: (data ?? []).length,
      });
    }

    if (action === "unsubscribe") {
      const endpoint = typeof body.endpoint === "string"
        ? body.endpoint
        : "";
      let deleteQuery = context.admin
        .from("web_push_subscriptions")
        .delete()
        .eq("team_id", teamId)
        .eq("user_id", context.user.id);
      if (endpoint) deleteQuery = deleteQuery.eq("endpoint", endpoint);
      const { error } = await deleteQuery;
      if (error) {
        throw new HttpError(
          500,
          "PUSH_UNSUBSCRIBE_FAILED",
          "The subscription could not be removed.",
        );
      }

      const { count, error: remainingError } = await context.admin
        .from("web_push_subscriptions")
        .select("id", { count: "exact", head: true })
        .eq("user_id", context.user.id);
      if (remainingError) {
        throw new HttpError(
          500,
          "PUSH_UNSUBSCRIBE_FAILED",
          "Remaining browser subscriptions could not be checked.",
        );
      }
      return jsonResponse(request, {
        ok: true,
        subscribed: false,
        keep_browser_subscription: (count ?? 0) > 0,
      });
    }

    if (action !== "subscribe") {
      throw new HttpError(
        400,
        "INVALID_ACTION",
        "The requested notification action is not supported.",
      );
    }

    const subscription = body.subscription;
    if (
      !subscription || typeof subscription !== "object" ||
      Array.isArray(subscription)
    ) {
      throw new HttpError(
        400,
        "INVALID_SUBSCRIPTION",
        "The browser subscription is invalid.",
      );
    }

    const value = subscription as Record<string, unknown>;
    const endpoint = requiredString(value.endpoint, "endpoint", 2048);
    let endpointUrl: URL;
    try {
      endpointUrl = new URL(endpoint);
    } catch {
      throw new HttpError(
        400,
        "INVALID_SUBSCRIPTION",
        "The browser subscription endpoint is invalid.",
      );
    }

    if (
      endpointUrl.protocol !== "https:" || endpointUrl.username ||
      endpointUrl.password || !isSupportedPushHost(endpointUrl.hostname)
    ) {
      throw new HttpError(
        400,
        "INVALID_SUBSCRIPTION",
        "The browser subscription endpoint must use a supported HTTPS push service.",
      );
    }

    const keys = value.keys;
    if (!keys || typeof keys !== "object" || Array.isArray(keys)) {
      throw new HttpError(
        400,
        "INVALID_SUBSCRIPTION",
        "The browser subscription keys are missing.",
      );
    }

    const keyValues = keys as Record<string, unknown>;
    const p256dh = requiredString(keyValues.p256dh, "p256dh", 128);
    const auth = requiredString(keyValues.auth, "auth", 64);
    if (
      decodeBase64Url(p256dh).length !== 65 ||
      decodeBase64Url(auth).length !== 16
    ) {
      throw new HttpError(
        400,
        "INVALID_SUBSCRIPTION",
        "The browser subscription keys have invalid lengths.",
      );
    }

    const expiry = value.expirationTime;
    const expirationTime = typeof expiry === "number" &&
        Number.isSafeInteger(expiry) && expiry > Date.now() &&
        expiry <= 8_640_000_000_000_000
      ? new Date(expiry).toISOString()
      : null;

    const { error: insertError } = await context.admin
      .from("web_push_subscriptions")
      .insert({
        team_id: teamId,
        user_id: context.user.id,
        endpoint,
        p256dh,
        auth,
        expiration_time: expirationTime,
      });

    if (insertError && insertError.code !== "23505") {
      throw new HttpError(
        500,
        "PUSH_SUBSCRIBE_FAILED",
        "The notification subscription could not be saved.",
      );
    }

    if (insertError?.code === "23505") {
      const { data: existing, error: lookupError } = await context.admin
        .from("web_push_subscriptions")
        .select("id")
        .eq("endpoint", endpoint)
        .eq("team_id", teamId)
        .eq("user_id", context.user.id)
        .maybeSingle();

      if (lookupError || !existing) {
        throw new HttpError(
          500,
          "PUSH_SUBSCRIBE_FAILED",
          "The notification subscription could not be verified.",
        );
      }

      const { error: updateError } = await context.admin
        .from("web_push_subscriptions")
        .update({
          p256dh,
          auth,
          expiration_time: expirationTime,
          updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id)
        .eq("user_id", context.user.id);

      if (updateError) {
        throw new HttpError(
          500,
          "PUSH_SUBSCRIBE_FAILED",
          "The notification subscription could not be refreshed.",
        );
      }
    }

    return jsonResponse(request, { ok: true, subscribed: true });
  } catch (error) {
    return handleError(request, error);
  }
});
