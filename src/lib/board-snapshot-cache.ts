/**
 * Last-good Board payloads for stale-while-revalidate remounts.
 * Live polls still refresh; this only paints the previous snapshot immediately.
 * Never stores passwords, tokens, or link-form drafts.
 */

export const BOARD_SNAPSHOT_CACHE_VERSION = 1 as const;
export const BOARD_SNAPSHOT_STORAGE_PREFIX = "familyboard_board_snapshot_v1";
/** Wall reloads after a few hours should fetch live data instead of a stale house. */
export const BOARD_SNAPSHOT_MAX_AGE_MS = 6 * 60 * 60 * 1000;
const FUTURE_SKEW_MS = 5 * 60 * 1000;

export type BoardSnapshotCache = {
  v: typeof BOARD_SNAPSHOT_CACHE_VERSION;
  savedAt: number;
  scope: string;
  fromKey: string;
  toInclusiveKey: string;
  selectedCalendarId: string;
  widgetLayout?: unknown;
  calendars?: unknown[];
  events?: unknown[];
  todayEvents?: unknown[];
  weather?: Record<string, unknown> | null;
  areas?: unknown[];
  hueAnyLightOn?: boolean;
  hueError?: string | null;
  hueNeedsPair?: boolean;
  catlink?: unknown;
  petlibro?: unknown;
  indoorClimate?: unknown;
  presence?: unknown;
  spotifyPlayback?: unknown;
  spotifyDevices?: unknown[];
};

export function boardSnapshotScope(email: string | null | undefined): string {
  const trimmed = email?.trim().toLowerCase();
  return trimmed ? `user:${trimmed}` : "wall";
}

export function boardSnapshotStorageKey(scope: string): string {
  return `${BOARD_SNAPSHOT_STORAGE_PREFIX}:${scope}`;
}

export function isBoardSnapshotCache(
  value: unknown,
  now = Date.now(),
): value is BoardSnapshotCache {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  if (s.v !== BOARD_SNAPSHOT_CACHE_VERSION) return false;
  if (typeof s.savedAt !== "number" || !Number.isFinite(s.savedAt)) return false;
  if (s.savedAt > now + FUTURE_SKEW_MS) return false;
  if (now - s.savedAt > BOARD_SNAPSHOT_MAX_AGE_MS) return false;
  if (typeof s.scope !== "string" || !s.scope) return false;
  if (typeof s.fromKey !== "string" || typeof s.toInclusiveKey !== "string") {
    return false;
  }
  if (typeof s.selectedCalendarId !== "string" || !s.selectedCalendarId) {
    return false;
  }
  return true;
}

export function parseBoardSnapshotCache(
  raw: string | null,
  now = Date.now(),
): BoardSnapshotCache | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    return isBoardSnapshotCache(parsed, now) ? parsed : null;
  } catch {
    return null;
  }
}

export function calendarSnapshotMatches(
  snapshot: BoardSnapshotCache,
  fromKey: string,
  toInclusiveKey: string,
  selectedCalendarId: string,
): boolean {
  return (
    snapshot.fromKey === fromKey &&
    snapshot.toInclusiveKey === toInclusiveKey &&
    snapshot.selectedCalendarId === selectedCalendarId
  );
}

export function readBoardSnapshotCache(
  scope: string,
  now = Date.now(),
): BoardSnapshotCache | null {
  try {
    if (typeof window === "undefined") return null;
    const parsed = parseBoardSnapshotCache(
      localStorage.getItem(boardSnapshotStorageKey(scope)),
      now,
    );
    if (!parsed || parsed.scope !== scope) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function writeBoardSnapshotCache(snapshot: BoardSnapshotCache): void {
  try {
    if (typeof window === "undefined") return;
    if (!isBoardSnapshotCache(snapshot, snapshot.savedAt)) return;
    localStorage.setItem(
      boardSnapshotStorageKey(snapshot.scope),
      JSON.stringify(snapshot),
    );
  } catch {
    /* private mode / quota — ignore */
  }
}
