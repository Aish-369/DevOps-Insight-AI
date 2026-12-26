export type MissionEventIdentity = {
  event_id: string;
  team_id: string;
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

type SeenRecord = {
  key: string;
  seenAt: number;
};

export const MISSION_EVENT_STORAGE_KEY = "devops-insight-seen-mission-events-v1";
export const MISSION_EVENT_DEDUPE_TTL_MS = 24 * 60 * 60 * 1000;
export const MISSION_EVENT_DEDUPE_LIMIT = 500;

const inMemorySeen = new Set<string>();

/**
 * Claims an event before any UI, desktop, or voice side effect runs.
 * The browser cache survives React remounts, page reloads, and duplicate deliveries across tabs.
 */
export function claimMissionEvent(
  event: MissionEventIdentity,
  userId: string,
  storage: StorageLike | null,
  now = Date.now(),
): boolean {
  if (!event.event_id.trim() || !event.team_id.trim() || !userId.trim()) return false;

  const key = `${userId}:${event.team_id}:${event.event_id}`;
  if (inMemorySeen.has(key)) return false;

  let records: SeenRecord[] = [];
  if (storage) {
    try {
      const parsed: unknown = JSON.parse(storage.getItem(MISSION_EVENT_STORAGE_KEY) ?? "[]");
      if (Array.isArray(parsed)) {
        records = parsed.filter((item): item is SeenRecord =>
          Boolean(item)
          && typeof item === "object"
          && typeof item.key === "string"
          && typeof item.seenAt === "number"
          && Number.isFinite(item.seenAt)
          && now - item.seenAt >= 0
          && now - item.seenAt <= MISSION_EVENT_DEDUPE_TTL_MS
        );
      }
    } catch {
      // A blocked or malformed browser storage must not break live announcements.
      records = [];
    }
  }

  if (records.some((record) => record.key === key)) {
    inMemorySeen.add(key);
    return false;
  }

  inMemorySeen.add(key);
  while (inMemorySeen.size > MISSION_EVENT_DEDUPE_LIMIT) {
    const oldest = inMemorySeen.values().next().value;
    if (oldest) inMemorySeen.delete(oldest);
  }

  if (storage) {
    const next = [...records.filter((record) => record.key !== key), { key, seenAt: now }]
      .slice(-MISSION_EVENT_DEDUPE_LIMIT);
    try {
      storage.setItem(MISSION_EVENT_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Keep the in-memory guard when browser storage is unavailable or full.
    }
  }

  return true;
}
