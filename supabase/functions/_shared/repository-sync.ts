export interface RepositorySyncRecord {
  github_repo_id: number;
  team_id: string;
  active?: boolean;
}

/** Repositories already owned by a different workspace must never be reassigned. */
export function getForeignRepositoryIds(
  existing: RepositorySyncRecord[],
  requestedTeamId: string,
): number[] {
  return [
    ...new Set(
      existing
        .filter((record) => record.team_id !== requestedTeamId)
        .map((record) => record.github_repo_id),
    ),
  ].sort((left, right) => left - right);
}

/** Only a complete GitHub inventory can safely deactivate repositories omitted from it. */
export function getStaleRepositoryIds(
  existing: RepositorySyncRecord[],
  syncedRepositoryIds: number[],
): number[] {
  const synced = new Set(syncedRepositoryIds);
  return [
    ...new Set(
      existing
        .filter((record) =>
          record.active !== false && !synced.has(record.github_repo_id)
        )
        .map((record) => record.github_repo_id),
    ),
  ].sort((left, right) => left - right);
}
