export interface DueAlertTeamRow {
  team_id: string;
}

/** Alerts are no longer useful as outbound notifications after this window. */
export const ALERT_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Return the creation-time cutoff for notifications that have not started
 * provider delivery. The queue row remains as audit history when expired.
 */
export function getAlertExpiryCutoff(
  now = Date.now(),
  maxAgeMs = ALERT_MAX_AGE_MS,
): string {
  if (!Number.isFinite(now) || !Number.isFinite(maxAgeMs) || maxAgeMs <= 0) {
    throw new RangeError(
      "Alert expiry time and age must be finite and positive.",
    );
  }
  return new Date(now - maxAgeMs).toISOString();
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

/**
 * The scheduler must not report a fully healthy run when any workspace failed
 * or any alert delivery was unsuccessful.
 */
export function isScheduledDispatchHealthy(
  workspaceErrorCount: number,
  failedDeliveryCount: number,
): boolean {
  return workspaceErrorCount === 0 && failedDeliveryCount === 0;
}
