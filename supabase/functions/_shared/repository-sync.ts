export interface RepositorySyncRecord {
  github_repo_id: number;
  team_id: string;
  active?: boolean;
}

/**
 * Repositories already owned by a different workspace must never be reassigned.
 */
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

/**
 * Only a complete GitHub inventory can safely deactivate repositories omitted
 * from it.
 */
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

/**
 * Keep paging when GitHub omits total_count but advertises another page.
 * Treating the first page length as the total would incorrectly deactivate
 * repositories that only appear on later pages.
 */
export function getExpectedRepositoryCount(
  reportedTotal: unknown,
  collectedCount: number,
  pageCount: number,
  hasNextPage: boolean,
): number {
  if (
    typeof reportedTotal === "number" &&
    Number.isSafeInteger(reportedTotal) &&
    reportedTotal >= 0
  ) {
    return reportedTotal;
  }
  return hasNextPage ? Number.MAX_SAFE_INTEGER : collectedCount + pageCount;
}

export type RepositoryPageDecision =
  | "complete"
  | "continue"
  | "empty_with_next_page"
  | "page_limit";

/**
 * A repository inventory is complete only when GitHub explicitly has no next
 * page.
 */
export function getRepositoryPageDecision(
  page: number,
  pageItemCount: number,
  hasNextPage: boolean,
  maxPages = 50,
): RepositoryPageDecision {
  if (!hasNextPage) return "complete";
  if (pageItemCount === 0) return "empty_with_next_page";
  if (page >= maxPages) return "page_limit";
  return "continue";
}

/**
 * Keep PostgREST reads/writes below the configured max_rows ceiling and avoid
 * oversized IN filters. Empty inputs produce no batches.
 */
export function chunkRepositoryRows<T>(
  rows: T[],
  batchSize = 1000,
): T[][] {
  if (!Number.isSafeInteger(batchSize) || batchSize <= 0) {
    throw new RangeError(
      "Repository batch size must be a positive safe integer.",
    );
  }
  const batches: T[][] = [];
  for (let offset = 0; offset < rows.length; offset += batchSize) {
    batches.push(rows.slice(offset, offset + batchSize));
  }
  return batches;
}

export type RepositoryMappingPageDecision =
  | "complete"
  | "continue"
  | "page_limit";

export function getRepositoryMappingPageDecision(
  page: number,
  rowCount: number,
  pageSize = 1000,
  maxPages = 50,
): RepositoryMappingPageDecision {
  if (rowCount < pageSize) return "complete";
  if (page >= maxPages) return "page_limit";
  return "continue";
}

/**
 * Reject inventories that changed while GitHub pagination was in progress or
 * repeated IDs across pages. Reconciliation must never use an inconsistent set.
 */
export function isRepositoryInventoryComplete(
  collectedCount: number,
  uniqueCount: number,
  expectedCount: number,
): boolean {
  return collectedCount === expectedCount &&
    uniqueCount === expectedCount;
}
