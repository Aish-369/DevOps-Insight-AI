export interface DueAlertTeamRow {
  team_id: string;
}

/**
 * Extract unique workspace IDs without relying on the PostgREST max_rows
 * setting. Callers may combine the results from multiple stable pages.
 */
export function getUniqueDueTeamIds(rows: DueAlertTeamRow[]): string[] {
  return [...new Set(rows.map((row) => row.team_id))];
}

export type DueWorkspacePageDecision = "continue" | "complete" | "page_limit";

/**
 * A short page proves the inventory is complete. A full final page cannot
 * silently truncate work; callers must fail closed at the configured limit.
 */
export function getDueWorkspacePageDecision(
  page: number,
  rowCount: number,
  pageSize = 1000,
  maxPages = 50,
): DueWorkspacePageDecision {
  if (rowCount < pageSize) return "complete";
  if (page >= maxPages) return "page_limit";
  return "continue";
}
