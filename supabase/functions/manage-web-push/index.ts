import { requireAuth } from "../_shared/auth.ts";
import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";

function requiredString(value: unknown, name: string, maxLength: number): string {
  if (typeof value !== "string" || value.length < 1 || value.length > maxLength) {
    throw new HttpError(400, "INVALID_REQUEST", `The ${name} value is invalid.`);
  }
  return value;
}

function decodeBase64Url(value: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new HttpError(400, "INVALID_SUBSCRIPTION", "The push subscription is invalid.");
  }
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(base64 + "=".repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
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
  if (error) throw new HttpError(500, "MEMBERSHIP_LOOKUP_FAILED", "Workspace access could not be verified.");
  if (!data) throw new HttpError(403, "TEAM_ACCESS_DENIED", "You are not a member of this workspace.");
}

Deno.serve(async (request: Request) => {
  const options = preflight(request);
  if (options) return options;
  try {
    assertAllowedOrigin(request);
    if (request.method !== "POST") {
      throw new HttpError(405, "METHOD_NOT_ALLOWED", "Use POST for this endpoint.");
    }
    const context = await requireAuth(request);
    const body = await readJsonObject(request);
    const action = requiredString(body.action, "action", 16);

    if (action === "config") {
      const publicKey = Deno.env.get("VAPID_PUBLIC_KEY")?.trim() ?? "";
      const privateKey = Deno.env.get("VAPID_PRIVATE_KEY")?.trim() ?? "";
      const subject = Deno.env.get("VAPID_SUBJECT")?.trim() ?? "";
      if (
        !/^[A-Za-z0-9_-]{80,100}$/.test(publicKey)
        || !/^[A-Za-z0-9_-]{40,50}$/.test(privateKey)
        || !/^(mailto:|https:\/\/).+/.test(subject)
      ) {
        throw new HttpError(503, "PUSH_NOT_CONFIGURED", "Background notifications are not configured yet.");
      }
      return jsonResponse(request, { ok: true, public_key: publicKey });
    }

    const teamId = requiredString(body.team_id, "team_id", 36);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(teamId)) {
      throw new HttpError(400, "INVALID_TEAM", "The workspace identifier is invalid.");
    }
    await assertTeamMember(context.admin, teamId, context.user.id);

    if (action === "status") {
      const { data, error } = await context.admin
        .from("web_push_subscriptions")
        .select("id,created_at")
        .eq("team_id", teamId)
        .eq("user_id", context.user.id);
      if (error) throw new HttpError(500, "PUSH_STATUS_FAILED", "Notification settings could not be loaded.");
      return jsonResponse(request, { ok: true, subscribed: (data ?? []).length > 0, count: (data ?? []).length });
    }

    if (action === "unsubscribe") {
      const endpoint = requiredString(body.endpoint, "endpoint", 2048);
      const { error } = await context.admin
        .from("web_push_subscriptions")
        .delete()
        .eq("team_id", teamId)
        .eq("user_id", context.user.id)
        .eq("endpoint", endpoint);
      if (error) throw new HttpError(500, "PUSH_UNSUBSCRIBE_FAILED", "The subscription could not be removed.");
      return jsonResponse(request, { ok: true, subscribed: false });
    }

    if (action !== "subscribe") {
      throw new HttpError(400, "INVALID_ACTION", "The requested notification action is not supported.");
    }

    const subscription = body.subscription;
    if (!subscription || typeof subscription !== "object" || Array.isArray(subscription)) {
      throw new HttpError(400, "INVALID_SUBSCRIPTION", "The browser subscription is invalid.");
    }
    const value = subscription as Record<string, unknown>;
    const endpoint = requiredString(value.endpoint, "endpoint", 2048);
    let endpointUrl: URL;
    try { endpointUrl = new URL(endpoint); } catch {
      throw new HttpError(400, "INVALID_SUBSCRIPTION", "The browser subscription endpoint is invalid.");
    }
    const pushHost = endpointUrl.hostname.toLowerCase();
    const supportedPushHost = pushHost === "fcm.googleapis.com"
      || pushHost === "updates.push.services.mozilla.com"
      || pushHost.endsWith(".notify.windows.com")
      || pushHost === "notify.windows.com"
      || pushHost === "web.push.apple.com";
    if (endpointUrl.protocol !== "https:" || endpointUrl.username || endpointUrl.password || !supportedPushHost) {
      throw new HttpError(400, "INVALID_SUBSCRIPTION", "The browser subscription endpoint must use HTTPS.");
    }
    const keys = value.keys;
    if (!keys || typeof keys !== "object" || Array.isArray(keys)) {
      throw new HttpError(400, "INVALID_SUBSCRIPTION", "The browser subscription keys are missing.");
    }
    const keyValues = keys as Record<string, unknown>;
    const p256dh = requiredString(keyValues.p256dh, "p256dh", 128);
    const auth = requiredString(keyValues.auth, "auth", 64);
    if (decodeBase64Url(p256dh).length !== 65 || decodeBase64Url(auth).length !== 16) {
      throw new HttpError(400, "INVALID_SUBSCRIPTION", "The browser subscription keys have invalid lengths.");
    }
    const expirationTime = typeof value.expirationTime === "number" && Number.isFinite(value.expirationTime)
      ? new Date(value.expirationTime).toISOString()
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
      throw new HttpError(500, "PUSH_SUBSCRIBE_FAILED", "The notification subscription could not be saved.");
    }
    if (insertError?.code === "23505") {
      const { data: existing, error: lookupError } = await context.admin
        .from("web_push_subscriptions")
        .select("id,user_id,team_id")
        .eq("endpoint", endpoint)
        .eq("team_id", teamId)
        .eq("user_id", context.user.id)
        .maybeSingle();
      if (lookupError) throw new HttpError(500, "PUSH_SUBSCRIBE_FAILED", "The notification subscription could not be verified.");
      if (existing && existing.user_id === context.user.id && existing.team_id === teamId) {
        const { error: updateError } = await context.admin
          .from("web_push_subscriptions")
          .update({ p256dh, auth, expiration_time: expirationTime, updated_at: new Date().toISOString() })
          .eq("id", existing.id)
          .eq("user_id", context.user.id);
        if (updateError) throw new HttpError(500, "PUSH_SUBSCRIBE_FAILED", "The notification subscription could not be refreshed.");
      } else if (existing) {
        throw new HttpError(409, "PUSH_ENDPOINT_IN_USE", "This browser subscription is already linked to another workspace account.");
      }
    }
    return jsonResponse(request, { ok: true, subscribed: true });
  } catch (error) {
    return handleError(request, error);
  }
});
