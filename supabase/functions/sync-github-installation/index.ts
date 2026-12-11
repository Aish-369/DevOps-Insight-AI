import {
  assertAllowedOrigin,
  handleError,
  HttpError,
  jsonResponse,
  preflight,
  readJsonObject,
} from "../_shared/http.ts";
import { requireAuth, requireTeamRole, writeAudit } from "../_shared/auth.ts";
import {
  createInstallationToken,
  githubInstallationRequest,
} from "../_shared/github.ts";
import {
  getExpectedRepositoryCount,
  getForeignRepositoryIds,
  getRepositoryPageDecision,
  getStaleRepositoryIds,
} from "../_shared/repository-sync.ts";

type GithubRepository = {
  id: number;
  full_name: string;
  default_branch?: string | null;
  private?: boolean;
  archived?: boolean;
};

type GithubRepositoryPage = {
  total_count: number;
  repositories: GithubRepository[];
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
    const teamId = typeof body.team_id === "string" ? body.team_id : "";
    const installationId = Number(body.installation_id);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
        .test(teamId) ||
      !Number.isSafeInteger(installationId) || installationId <= 0
    ) {
      throw new HttpError(
        400,
        "INVALID_REQUEST",
        "A valid team and installation ID are required.",
      );
    }

    await requireTeamRole(context, teamId);
    const { data: installation, error } = await context.admin
      .from("github_installations")
      .select("installation_id,team_id,account_login,repository_selection")
      .eq("team_id", teamId)
      .eq("installation_id", installationId)
      .is("suspended_at", null)
      .is("deleted_at", null)
      .maybeSingle();

    if (error || !installation) {
      throw new HttpError(
        404,
        "INSTALLATION_NOT_FOUND",
        "The active GitHub installation was not found for this team.",
      );
    }

    const token = await createInstallationToken(installationId);
    const repositories: GithubRepository[] = [];
    let expectedTotal = Number.MAX_SAFE_INTEGER;
    let inventoryComplete = false;

    for (let page = 1; page <= 50; page += 1) {
      const result = await githubInstallationRequest<GithubRepositoryPage>(
        token,
        "/installation/repositories?per_page=100&page=" + page,
      );
      const pageRepositories = result.data.repositories ?? [];
      if (!Array.isArray(pageRepositories)) {
        throw new HttpError(
          502,
          "GITHUB_REPOSITORY_RESPONSE_INVALID",
          "GitHub returned an invalid repository list.",
        );
      }
      const hasNextPage = Boolean(result.nextPage);
      expectedTotal = getExpectedRepositoryCount(
        result.data.total_count,
        repositories.length,
        pageRepositories.length,
        hasNextPage,
      );
      repositories.push(...pageRepositories);
      const decision = getRepositoryPageDecision(
        page,
        pageRepositories.length,
        hasNextPage,
      );
      if (decision === "empty_with_next_page") {
        throw new HttpError(
          502,
          "GITHUB_REPOSITORY_INVENTORY_INCOMPLETE",
          "GitHub advertised another repository page but returned an empty page.",
        );
      }
      if (decision === "page_limit") {
        throw new HttpError(
          502,
          "GITHUB_REPOSITORY_LIMIT",
          "The installation has too many repositories for one sync operation.",
        );
      }
      if (decision === "complete") {
        inventoryComplete = true;
        break;
      }
    }

    if (!inventoryComplete || repositories.length < expectedTotal) {
      throw new HttpError(
        502,
        "GITHUB_REPOSITORY_INVENTORY_INCOMPLETE",
        "GitHub repository pagination did not produce a complete inventory.",
      );
    }

    const syncedAt = new Date().toISOString();
    const uniqueRepositories = [
      ...new Map(
        repositories.map((repository) => [repository.id, repository]),
      ).values(),
    ];
    const rows = uniqueRepositories.map((repository) => ({
      github_repo_id: repository.id,
      team_id: teamId,
      installation_id: installationId,
      full_name: repository.full_name,
      default_branch: repository.default_branch ?? null,
      is_private: Boolean(repository.private),
      archived: Boolean(repository.archived),
      active: true,
      last_synced_at: syncedAt,
    }));
    const repositoryIds = rows.map((row) => row.github_repo_id);

    if (repositoryIds.length > 0) {
      const { data: existingOwnership, error: ownershipError } = await context
        .admin
        .from("team_repositories")
        .select("github_repo_id,team_id")
        .in("github_repo_id", repositoryIds);
      if (ownershipError) {
        throw new HttpError(
          500,
          "REPOSITORY_OWNERSHIP_LOOKUP_FAILED",
          "Existing repository workspace ownership could not be checked.",
        );
      }
      if (getForeignRepositoryIds(existingOwnership ?? [], teamId).length > 0) {
        throw new HttpError(
          409,
          "REPOSITORY_ALREADY_LINKED",
          "One or more repositories are already connected to another workspace.",
        );
      }
    }

    if (rows.length > 0) {
      const { error: insertError } = await context.admin
        .from("team_repositories")
        .upsert(rows, {
          onConflict: "github_repo_id",
          ignoreDuplicates: true,
        });
      if (insertError) {
        throw new HttpError(
          500,
          "REPOSITORY_SYNC_FAILED",
          "Repository data could not be saved.",
        );
      }

      const { data: persistedOwnership, error: persistedOwnershipError } =
        await context.admin
          .from("team_repositories")
          .select("github_repo_id,team_id")
          .in("github_repo_id", repositoryIds);
      if (persistedOwnershipError) {
        throw new HttpError(
          500,
          "REPOSITORY_OWNERSHIP_VERIFY_FAILED",
          "Saved repository ownership could not be verified.",
        );
      }
      const persistedIds = new Set(
        (persistedOwnership ?? []).map((row) => row.github_repo_id),
      );
      const missingIds = repositoryIds.filter((id) => !persistedIds.has(id));
      const foreignIds = getForeignRepositoryIds(
        persistedOwnership ?? [],
        teamId,
      );
      if (missingIds.length > 0 || foreignIds.length > 0) {
        throw new HttpError(
          409,
          "REPOSITORY_ALREADY_LINKED",
          "Repository ownership changed while synchronization was running. No existing workspace ownership was overwritten.",
        );
      }

      for (const row of rows) {
        const { data: updatedRow, error: updateError } = await context.admin
          .from("team_repositories")
          .update({
            installation_id: row.installation_id,
            full_name: row.full_name,
            default_branch: row.default_branch,
            is_private: row.is_private,
            archived: row.archived,
            active: true,
            last_synced_at: syncedAt,
          })
          .eq("github_repo_id", row.github_repo_id)
          .eq("team_id", teamId)
          .select("github_repo_id")
          .maybeSingle();
        if (updateError || !updatedRow) {
          throw new HttpError(
            500,
            "REPOSITORY_SYNC_FAILED",
            "Repository metadata could not be refreshed safely.",
          );
        }
      }
    }

    const { data: currentMappings, error: currentMappingsError } = await context
      .admin
      .from("team_repositories")
      .select("github_repo_id,team_id,active")
      .eq("team_id", teamId)
      .eq("installation_id", installationId)
      .eq("active", true);
    if (currentMappingsError) {
      throw new HttpError(
        500,
        "REPOSITORY_RECONCILIATION_LOOKUP_FAILED",
        "Previously synced repositories could not be reconciled.",
      );
    }
    const staleRepositoryIds = getStaleRepositoryIds(
      currentMappings ?? [],
      repositoryIds,
    );
    if (staleRepositoryIds.length > 0) {
      const { error: deactivateError } = await context.admin
        .from("team_repositories")
        .update({ active: false, last_synced_at: syncedAt })
        .eq("team_id", teamId)
        .eq("installation_id", installationId)
        .in("github_repo_id", staleRepositoryIds);
      if (deactivateError) {
        throw new HttpError(
          500,
          "REPOSITORY_RECONCILIATION_FAILED",
          "Repositories removed from the GitHub installation could not be deactivated.",
        );
      }
    }

    const { error: reconcileError } = await context.admin
      .from("github_installations")
      .update({ last_reconciled_at: syncedAt })
      .eq("installation_id", installationId)
      .eq("team_id", teamId);
    if (reconcileError) {
      throw new HttpError(
        500,
        "INSTALLATION_UPDATE_FAILED",
        "Installation sync status could not be saved.",
      );
    }

    await writeAudit(
      context.admin,
      teamId,
      context.user.id,
      "github.repositories.synced",
      {
        installation_id: installationId,
        repository_count: rows.length,
      },
    );

    return jsonResponse(request, {
      ok: true,
      installation_id: installationId,
      repository_count: rows.length,
      synced_at: syncedAt,
      partial: repositories.length < expectedTotal,
    });
  } catch (error) {
    return handleError(request, error);
  }
});
