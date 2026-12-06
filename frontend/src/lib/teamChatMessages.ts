export type TimestampedTeamMessage = {
  id: string;
  created_at: string;
};

export const TEAM_CHAT_HISTORY_LIMIT = 100;

/** Convert a descending (newest-first) database page into chronological UI order. */
export function toChronologicalMessages<T extends TimestampedTeamMessage>(
  newestFirst: T[],
): T[] {
  return [...newestFirst].reverse();
}

/** Merge an insert/update while retaining only the most recent history window. */
export function mergeRecentMessages<T extends TimestampedTeamMessage>(
  current: T[],
  incoming: T,
): T[] {
  const next = current.filter((message) => message.id !== incoming.id);
  next.push(incoming);
  next.sort((left, right) =>
    Date.parse(left.created_at) - Date.parse(right.created_at) ||
    left.id.localeCompare(right.id)
  );
  return next.slice(-TEAM_CHAT_HISTORY_LIMIT);
}
