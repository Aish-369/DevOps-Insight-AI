import { requireAuth, writeAudit } from "../_shared/auth.ts";
import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";

interface ManageMemberResult {
  ok: boolean;
  code?: string;
  action?: "remove" | "set_role";
  previous_role?: "owner" | "admin" | "member";
  role?: "admin" | "member";
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function memberManagementError(code: string): HttpError {
  const messages: Record<string, string> = {
    TEAM_ADMIN_REQUIRED:
      "Only team owners and administrators can manage members.",
    OWNER_MEMBERSHIP_PROTECTED:
      "Owner membership cannot be changed or removed through member management.",
    OWNER_PERMISSION_REQUIRED:
      "Only the owner can manage administrator accounts or promote members.",
    INVALID_ROLE:
      "A member can be assigned only the member or admin role. Ownership transfer is a separate action.",
    SELF_MANAGEMENT_BLOCKED:
      "You cannot change or remove your own membership here.",
    TEAM_MEMBER_NOT_FOUND:
      "The team member was not found.",
    INVALID_MEMBER:
      "A valid team, member and action are required.",
  };
  const status = code === "TEAM_MEMBER_NOT_FOUND"
    ? 404
    : code === "TEAM_ADMIN_REQUIRED" ||
        code === "OWNER_MEMBERSHIP_PROTECTED" ||
        code === "OWNER_PERMISSION_REQUIRED"
    ? 403
    : 400;
  return new HttpError(
    status,
    code,
    messages[code] ?? "This membership operation is not allowed.",
  );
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
    const userId = typeof body.user_id === "string" ? body.user_id : "";
    const action = body.action;
    const requestedRole = body.role;

    if (
      !UUID_PATTERN.test(teamId) ||
      !UUID_PATTERN.test(userId) ||
      (action !== "remove" && action !== "set_role")
    ) {
      throw new HttpError(
        400,
        "INVALID_MEMBER",
        "A valid team, member and action are required.",
      );
    }

    // The database locks both the actor and target membership rows, checks
    // current RBAC, and performs the mutation in one transaction. The
    // caller's JWT is preserved so auth.uid() cannot be client-forged.
    const { data, error } = await context.userClient.rpc(
      "manage_team_member",
      {
        p_team_id: teamId,
        p_user_id: userId,
        p_action: action,
        p_role: typeof requestedRole === "string" ? requestedRole : null,
      },
    );
    if (error) {
      console.error("Member management RPC failed", {
        code: error.code,
        message: error.message,
      });
      throw new HttpError(
        500,
        "MEMBER_MANAGEMENT_FAILED",
        "The membership could not be changed.",
      );
    }

    const result = data as ManageMemberResult | null;
    if (!result?.ok) {
      throw memberManagementError(result?.code ?? "MEMBER_MANAGEMENT_FAILED");
    }

    if (action === "set_role") {
      if (!result.role || !result.previous_role) {
        throw new HttpError(
          500,
          "MEMBER_MANAGEMENT_RESULT_INVALID",
          "The membership update could not be verified.",
        );
      }
      await writeAudit(
        context.admin,
        teamId,
        context.user.id,
        "team.member.role_changed",
        {
          subject_user_id: userId,
          previous_role: result.previous_role,
          new_role: result.role,
        },
      );
      return jsonResponse(request, {
        ok: true,
        user_id: userId,
        role: result.role,
      });
    }

    await writeAudit(
      context.admin,
      teamId,
      context.user.id,
      "team.member.removed",
      {
        subject_user_id: userId,
        previous_role: result.previous_role,
      },
    );
    return jsonResponse(request, { ok: true, removed_user_id: userId });
  } catch (error) {
    return handleError(request, error);
  }
});
