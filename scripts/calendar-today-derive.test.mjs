/**
 * Pure helpers for the calendar.events.today speedup (derive Today from the
 * range fetch; short server cache; Google access-token freshness).
 * Mirrors `rangeCoversDateKey` / `isGoogleAccessTokenFresh` without pulling
 * calendar-layout (which imports display-timezone without a .ts suffix).
 */
import test from "node:test";
import assert from "node:assert/strict";
import {
  CALENDAR_EVENTS_CACHE_TTL_MS,
  calendarEventsCacheKey,
  getCachedCalendarEvents,
  invalidateCalendarEventsCache,
  resetCalendarEventsCacheForTests,
  setCachedCalendarEvents,
} from "../src/lib/calendar-events-cache.ts";

function rangeCoversDateKey(keys, dateKey) {
  return dateKey >= keys.fromKey && dateKey <= keys.toInclusiveKey;
}

function isGoogleAccessTokenFresh(tokens, now = Date.now()) {
  return Boolean(
    tokens.access_token &&
      tokens.expiry_date &&
      tokens.expiry_date - now > 60_000,
  );
}

test("rangeCoversDateKey includes inclusive ends", () => {
  const keys = { fromKey: "2026-12-01", toInclusiveKey: "2026-12-21" };
  assert.equal(rangeCoversDateKey(keys, "2026-12-01"), true);
  assert.equal(rangeCoversDateKey(keys, "2026-12-06"), true);
  assert.equal(rangeCoversDateKey(keys, "2026-12-21"), true);
  assert.equal(rangeCoversDateKey(keys, "2026-11-30"), false);
  assert.equal(rangeCoversDateKey(keys, "2026-12-22"), false);
});

test("calendar events cache hits within TTL and misses after", () => {
  resetCalendarEventsCacheForTests();
  const key = calendarEventsCacheKey("primary", "a", "b");
  const payload = { events: [{ id: "1" }] };
  const t0 = 1_000_000;
  setCachedCalendarEvents(key, payload, t0);
  assert.deepEqual(getCachedCalendarEvents(key, t0 + 1_000), payload);
  assert.equal(
    getCachedCalendarEvents(key, t0 + CALENDAR_EVENTS_CACHE_TTL_MS + 1),
    null,
  );
  setCachedCalendarEvents(key, payload, t0);
  invalidateCalendarEventsCache();
  assert.equal(getCachedCalendarEvents(key, t0 + 1), null);
});

test("isGoogleAccessTokenFresh requires access token and future expiry", () => {
  const now = 1_700_000_000_000;
  assert.equal(isGoogleAccessTokenFresh({}, now), false);
  assert.equal(
    isGoogleAccessTokenFresh(
      { access_token: "x", expiry_date: now + 30_000 },
      now,
    ),
    false,
  );
  assert.equal(
    isGoogleAccessTokenFresh(
      { access_token: "x", expiry_date: now + 120_000 },
      now,
    ),
    true,
  );
});
