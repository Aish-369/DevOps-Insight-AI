import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";
import { requireAuth, writeAudit } from "../_shared/auth.ts";
import { randomToken, sha256Hex } from "../_shared/security.ts";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface CreateInvitationResult {
  ok: boolean;
  code?: string;
  invitation_id?: string;
  expires_at?: string;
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
    const email = typeof body.email === "string"
      ? body.email.trim().toLowerCase()
      : "";
    const requestedRole = typeof body.role === "string" ? body.role : "member";

    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(teamId)
    ) {
      throw new HttpError(
        400,
        "INVALID_TEAM_ID",
        "A valid team ID is required.",
      );
    }
    if (!EMAIL_PATTERN.test(email) || email.length > 254) {
      throw new HttpError(
        400,
        "INVALID_EMAIL",
        "Enter a valid invitation email address.",
      );
    }
    if (requestedRole !== "member" && requestedRole !== "admin") {
      throw new HttpError(
        400,
        "INVALID_ROLE",
        "Invitations can only be for admin or member roles.",
      );
    }

    const token = randomToken(32);
    const tokenHash = await sha256Hex(token);

    // The JWT-scoped RPC derives invited_by from auth.uid(), locks the
    // inviter's membership and enforces owner/admin role policy atomically.
    const { data, error } = await context.userClient.rpc(
      "create_team_invitation",
      {
        p_team_id: teamId,
        p_email: email,
        p_role: requestedRole,
        p_token_hash: tokenHash,
      },
    );
    if (error) {
      console.error("Invitation creation RPC failed", {
        code: error.code,
        message: error.message,
      });
      throw new HttpError(
        500,
        "INVITATION_CREATE_FAILED",
        "The invitation could not be created.",
      );
    }

    const result = data as CreateInvitationResult | null;
    if (!result?.ok || !result.invitation_id || !result.expires_at) {
      const code = result?.code ?? "INVITATION_CREATE_FAILED";
      if (code === "TEAM_ACCESS_DENIED" || code === "ROLE_ESCALATION_DENIED") {
        throw new HttpError(
          403,
          code,
          code === "ROLE_ESCALATION_DENIED"
            ? "Only a team owner can invite an administrator."
            : "You do not have permission to invite members to this team.",
        );
      }
      if (code === "INVITATION_ALREADY_PENDING") {
        throw new HttpError(
          409,
          code,
          "A pending invitation already exists for this email.",
        );
      }
      if (code === "SELF_INVITATION") {
        throw new HttpError(
          400,
          code,
          "You cannot invite your own email address.",
        );
      }
      throw new HttpError(
        code === "TEAM_NOT_FOUND" ? 404 : 400,
        code,
        "The invitation details are invalid or the team was not found.",
      );
    }

    const appBaseUrl = (Deno.env.get("APP_BASE_URL")?.trim() ||
      "https://dev-ops-insight-ai.vercel.app").replace(/\/$/, "");
    const inviteUrl = new URL("/accept-invitation", appBaseUrl);
    inviteUrl.searchParams.set("token", token);

    await writeAudit(
      context.admin,
      teamId,
      context.user.id,
      "team.invitation.created",
      {
        invitation_id: result.invitation_id,
        role: requestedRole,
      },
    );

    return jsonResponse(request, {
      ok: true,
      invitation_id: result.invitation_id,
      invitation_url: inviteUrl.toString(),
      expires_at: result.expires_at,
    }, 201);
  } catch (error) {
    return handleError(request, error);
  }
});
