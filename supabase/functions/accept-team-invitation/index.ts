import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";
import { requireAuth, writeAudit } from "../_shared/auth.ts";
import { sha256Hex } from "../_shared/security.ts";

interface AcceptInvitationResult {
  ok: boolean;
  code?: string;
  team_id?: string;
  role?: string;
  invitation_id?: string;
  already_accepted?: boolean;
}

function invitationError(code: string): HttpError {
  switch (code) {
    case "AUTH_REQUIRED":
      return new HttpError(401, code, "Please sign in and try again.");
    case "VERIFIED_EMAIL_REQUIRED":
      return new HttpError(
        403,
        code,
        "Sign in with a verified email address to accept this invitation.",
      );
    case "INVITATION_EMAIL_MISMATCH":
      return new HttpError(
        403,
        code,
        "Sign in with the email address that received this invitation.",
      );
    case "INVITATION_EXPIRED":
      return new HttpError(
        410,
        code,
        "This invitation has expired. Ask a team administrator to send a new one.",
      );
    case "INVALID_TOKEN":
      return new HttpError(
        400,
        code,
        "The invitation link is invalid or expired.",
      );
    case "INVITATION_NOT_FOUND":
    case "INVITATION_NOT_PENDING":
    case "INVITATION_ALREADY_USED":
      return new HttpError(
        409,
        code,
        "This invitation is invalid, expired, revoked or already used.",
      );
    default:
      return new HttpError(
        403,
        code || "INVITATION_NOT_AVAILABLE",
        "This invitation cannot be accepted.",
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
        "Use POST for this operation.",
      );
    }

    const context = await requireAuth(request);
    const body = await readJsonObject(request);
    const token = typeof body.token === "string" ? body.token.trim() : "";
    if (!/^[0-9a-f]{64}$/i.test(token)) {
      throw new HttpError(
        400,
        "INVALID_INVITATION_TOKEN",
        "The invitation link is invalid or expired.",
      );
    }

    // The JWT-scoped client is essential: auth.uid() in the SECURITY DEFINER
    // RPC must come from the verified caller JWT, never from request JSON.
    const tokenHash = await sha256Hex(token);
    const { data, error } = await context.userClient.rpc(
      "accept_team_invitation",
      { p_token_hash: tokenHash },
    );
    if (error) {
      console.error("Invitation acceptance RPC failed", {
        code: error.code,
        message: error.message,
      });
      throw new HttpError(
        500,
        "INVITATION_ACCEPT_FAILED",
        "Your invitation could not be accepted. Please try again.",
      );
    }

    const result = data as AcceptInvitationResult | null;
    if (!result?.ok || !result.team_id || !result.role) {
      throw invitationError(result?.code ?? "INVITATION_NOT_AVAILABLE");
    }

    if (!result.already_accepted) {
      await writeAudit(
        context.admin,
        result.team_id,
        context.user.id,
        "team.invitation.accepted",
        { invitation_id: result.invitation_id },
      );
    }

    return jsonResponse(request, {
      ok: true,
      team_id: result.team_id,
      role: result.role,
      already_accepted: Boolean(result.already_accepted),
    });
  } catch (error) {
    return handleError(request, error);
  }
});
