import { requireAuth } from "../_shared/auth.ts";
import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";

interface RevokeInvitationResult {
  ok: boolean;
  code?: string;
  already_revoked?: boolean;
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
    const invitationId = typeof body.invitation_id === "string"
      ? body.invitation_id
      : "";
    const uuidPattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    if (!uuidPattern.test(teamId) || !uuidPattern.test(invitationId)) {
      throw new HttpError(
        400,
        "INVALID_INVITATION",
        "A valid team and invitation ID are required.",
      );
    }

    // The database re-checks the caller's live team role inside the same
    // transaction that locks and transitions the invitation row.
    const { data, error } = await context.userClient.rpc(
      "revoke_team_invitation",
      { p_team_id: teamId, p_invitation_id: invitationId },
    );
    if (error) {
      console.error("Invitation revocation RPC failed", {
        code: error.code,
        message: error.message,
      });
      throw new HttpError(
        500,
        "INVITATION_REVOKE_FAILED",
        "The invitation could not be revoked.",
      );
    }

    const result = data as RevokeInvitationResult | null;
    if (!result?.ok) {
      const code = result?.code ?? "INVITATION_REVOKE_FAILED";
      if (code === "RATE_LIMIT_EXCEEDED") {
        throw new HttpError(
          429,
          code,
          "Too many requests. Please wait one minute and try again.",
        );
      }
      if (code === "TEAM_ACCESS_DENIED" || code === "ROLE_ESCALATION_DENIED") {
        throw new HttpError(
          403,
          code,
          "You do not have permission to revoke this invitation.",
        );
      }
      throw new HttpError(
        code === "INVITATION_NOT_FOUND" ? 404 : 409,
        code,
        "The invitation is not pending and cannot be revoked.",
      );
    }

    return jsonResponse(request, {
      ok: true,
      invitation_id: invitationId,
      already_revoked: Boolean(result.already_revoked),
    });
  } catch (error) {
    return handleError(request, error);
  }
});
