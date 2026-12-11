import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";
import { requireAuth, requireTeamRole } from "../_shared/auth.ts";
import { githubAppRequest } from "../_shared/github.ts";
import { sha256Hex } from "../_shared/security.ts";
import { getInstallationOwnershipDisposition } from "../_shared/github-installation-ownership.ts";

type GithubInstallation = {
  id: number;
  account?: { login?: string; type?: string };
  repository_selection?: string;
  suspended_at?: string | null;
};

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
    const state = typeof body.state === "string" ? body.state.trim() : "";
    const installationId = Number(body.installation_id);

    if (
      !/^[0-9a-f]{64}$/i.test(state) || !Number.isSafeInteger(installationId) ||
      installationId <= 0
    ) {
      throw new HttpError(
        400,
        "INVALID_INSTALLATION_CALLBACK",
        "The GitHub installation response is invalid.",
      );
    }

    const stateHash = await sha256Hex(state);
    const { data: stateRecord, error: stateError } = await context.admin
      .from("github_installation_states")
      .select("id,team_id,user_id,expires_at,consumed_at")
      .eq("state_hash", stateHash)
      .eq("user_id", context.user.id)
      .maybeSingle();

    if (
      stateError || !stateRecord || stateRecord.consumed_at ||
      Date.parse(stateRecord.expires_at) <= Date.now()
    ) {
      throw new HttpError(
        400,
        "INSTALLATION_STATE_INVALID",
        "The GitHub installation request is invalid or expired. Start again.",
      );
    }

    await requireTeamRole(context, stateRecord.team_id);

    const { data: existingInstallation, error: existingError } = await context
      .admin
      .from("github_installations")
      .select("installation_id,team_id")
      .eq("installation_id", installationId)
      .maybeSingle();

    if (existingError) {
      throw new HttpError(
        500,
        "INSTALLATION_LOOKUP_FAILED",
        "The GitHub installation could not be checked.",
      );
    }
    if (
      existingInstallation &&
      existingInstallation.team_id !== stateRecord.team_id
    ) {
      throw new HttpError(
        409,
        "INSTALLATION_ALREADY_LINKED",
        "This GitHub App installation is already connected to another workspace.",
      );
    }

    const installation = await githubAppRequest<GithubInstallation>(
      "/app/installations/" + installationId,
    );
    if (
      installation.id !== installationId ||
      !installation.account?.login ||
      !installation.account.type
    ) {
      throw new HttpError(
        400,
        "INSTALLATION_NOT_FOUND",
        "GitHub did not return a valid installation.",
      );
    }

    // Verify the installation with GitHub before consuming the one-time state.
    // A transient GitHub API failure must not make a valid callback unretryable.
    const claimedAt = new Date().toISOString();
    const { data: claimedState, error: claimError } = await context.admin
      .from("github_installation_states")
      .update({ consumed_at: claimedAt })
      .eq("id", stateRecord.id)
      .eq("user_id", context.user.id)
      .is("consumed_at", null)
      .gt("expires_at", claimedAt)
      .select("id")
      .maybeSingle();
    if (claimError || !claimedState) {
      throw new HttpError(
        409,
        "INSTALLATION_STATE_ALREADY_USED",
        "This GitHub installation callback was already used. Start a new connection.",
      );
    }

    const releaseClaimedState = async () => {
      const { error: releaseError } = await context.admin
        .from("github_installation_states")
        .update({ consumed_at: null })
        .eq("id", stateRecord.id)
        .eq("user_id", context.user.id)
        .eq("consumed_at", claimedAt);
      if (releaseError) {
        console.error("GitHub installation state claim could not be released", {
          code: releaseError.code,
        });
      }
    };

    // Claim with DO NOTHING semantics first. A preflight SELECT alone is not
    // sufficient: two workspaces can race to connect the same installation.
    // The primary-key conflict must never overwrite the existing team_id.
    const { error: insertError } = await context.admin
      .from("github_installations")
      .upsert({
        installation_id: installation.id,
        team_id: stateRecord.team_id,
        account_login: installation.account.login,
        account_type: installation.account.type,
        repository_selection: installation.repository_selection ?? "selected",
        suspended_at: installation.suspended_at ?? null,
        deleted_at: null,
        created_by: context.user.id,
        last_reconciled_at: new Date().toISOString(),
      }, { onConflict: "installation_id", ignoreDuplicates: true });

    if (insertError) {
      await releaseClaimedState();
      throw new HttpError(
        500,
        "INSTALLATION_SAVE_FAILED",
        "The GitHub installation could not be saved.",
      );
    }

    const { data: persistedInstallation, error: ownershipLookupError } =
      await context.admin
        .from("github_installations")
        .select("team_id")
        .eq("installation_id", installation.id)
        .maybeSingle();

    if (ownershipLookupError || !persistedInstallation) {
      await releaseClaimedState();
      throw new HttpError(
        500,
        "INSTALLATION_OWNERSHIP_CHECK_FAILED",
        "The GitHub installation ownership could not be verified.",
      );
    }

    const ownership = getInstallationOwnershipDisposition(
      persistedInstallation.team_id,
      stateRecord.team_id,
    );
    if (ownership === "different_team") {
      await releaseClaimedState();
      throw new HttpError(
        409,
        "INSTALLATION_ALREADY_LINKED",
        "This GitHub App installation is already connected to another workspace.",
      );
    }
    if (ownership === "unclaimed") {
      await releaseClaimedState();
      throw new HttpError(
        500,
        "INSTALLATION_OWNERSHIP_CHECK_FAILED",
        "The GitHub installation ownership could not be verified.",
      );
    }

    // Refresh metadata only when the persisted owner is still this workspace.
    const { data: updatedInstallation, error: updateError } = await context
      .admin
      .from("github_installations")
      .update({
        account_login: installation.account.login,
        account_type: installation.account.type,
        repository_selection: installation.repository_selection ?? "selected",
        suspended_at: installation.suspended_at ?? null,
        deleted_at: null,
        created_by: context.user.id,
        last_reconciled_at: new Date().toISOString(),
      })
      .eq("installation_id", installation.id)
      .eq("team_id", stateRecord.team_id)
      .select("installation_id")
      .maybeSingle();

    if (updateError || !updatedInstallation) {
      await releaseClaimedState();
      throw new HttpError(
        500,
        "INSTALLATION_SAVE_FAILED",
        "The GitHub installation could not be saved.",
      );
    }

    const { error: auditError } = await context.admin
      .from("team_audit_events")
      .insert({
        team_id: stateRecord.team_id,
        actor_user_id: context.user.id,
        event_type: "github.installation.connected",
        details: {
          installation_id: installation.id,
          account_login: installation.account.login,
          account_type: installation.account.type,
        },
      });
    if (auditError) {
      await releaseClaimedState();
      throw new HttpError(
        500,
        "INSTALLATION_AUDIT_FAILED",
        "The GitHub installation could not be finalized.",
      );
    }

    return jsonResponse(request, {
      ok: true,
      team_id: stateRecord.team_id,
      installation_id: installation.id,
      account_login: installation.account.login,
      account_type: installation.account.type,
      repository_selection: installation.repository_selection ?? "selected",
    }, 201);
  } catch (error) {
    return handleError(request, error);
  }
});
