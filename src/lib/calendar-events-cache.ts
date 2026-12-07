/**
 * Short in-memory cache for Google Calendar events.list responses.
 * Wall polls every 60s; a ~45s TTL lets consecutive polls reuse work without
 * serving stale data after create/edit/delete (those call invalidate).
 */

type CacheEntry = { at: number; payload: { events: unknown[] } };

const store = new Map<string, CacheEntry>();

/** Under the 60s board poll; long enough to absorb serial widget fan-out. */
export const CALENDAR_EVENTS_CACHE_TTL_MS = 45_000;

export function calendarEventsCacheKey(
  calendarId: string,
  from: string,
  to: string,
): string {
  return `${calendarId}\u0000${from}\u0000${to}`;
}

export function getCachedCalendarEvents(
  key: string,
  now = Date.now(),
): { events: unknown[] } | null {
  const hit = store.get(key);
  if (!hit) return null;
  if (now - hit.at > CALENDAR_EVENTS_CACHE_TTL_MS) {
    store.delete(key);
    return null;
  }
  return hit.payload;
}

export function setCachedCalendarEvents(
  key: string,
  payload: { events: unknown[] },
  now = Date.now(),
): void {
  store.set(key, { at: now, payload });
}

export function invalidateCalendarEventsCache(): void {
  store.clear();
}

/** Test helper. */
export function resetCalendarEventsCacheForTests(): void {
  store.clear();
}
