import test from "node:test";
import assert from "node:assert/strict";
import {
  BOARD_SNAPSHOT_MAX_AGE_MS,
  boardSnapshotScope,
  boardSnapshotStorageKey,
  calendarSnapshotMatches,
  isBoardSnapshotCache,
  parseBoardSnapshotCache,
} from "../src/lib/board-snapshot-cache.ts";

const now = 1_800_000_000_000;

function sample(overrides = {}) {
  return {
    v: 1,
    savedAt: now - 60_000,
    scope: "wall",
    fromKey: "2026-12-21",
    toInclusiveKey: "2027-01-10",
    selectedCalendarId: "primary",
    weather: { temperatureF: 62 },
    ...overrides,
  };
}

test("wall vs signed-in snapshot scope", () => {
  assert.equal(boardSnapshotScope(null), "wall");
  assert.equal(boardSnapshotScope("  "), "wall");
  assert.equal(boardSnapshotScope("Hugo@Example.com"), "user:hugo@example.com");
  assert.equal(
    boardSnapshotStorageKey("wall"),
    "familyboard_board_snapshot_v1:wall",
  );
});

test("parse accepts a fresh snapshot and rejects stale or mismatched shapes", () => {
  const fresh = sample();
  assert.equal(isBoardSnapshotCache(fresh, now), true);
  assert.deepEqual(parseBoardSnapshotCache(JSON.stringify(fresh), now), fresh);

  assert.equal(
    isBoardSnapshotCache(sample({ savedAt: now - BOARD_SNAPSHOT_MAX_AGE_MS - 1 }), now),
    false,
  );
  assert.equal(isBoardSnapshotCache(sample({ v: 2 }), now), false);
  assert.equal(parseBoardSnapshotCache("{", now), null);
  assert.equal(parseBoardSnapshotCache(null, now), null);
});

test("calendar events restore only when range and calendar match", () => {
  const snap = sample({ selectedCalendarId: "berkeley" });
  assert.equal(
    calendarSnapshotMatches(snap, "2026-12-21", "2027-01-10", "berkeley"),
    true,
  );
  assert.equal(
    calendarSnapshotMatches(snap, "2026-12-22", "2027-01-11", "berkeley"),
    false,
  );
  assert.equal(
    calendarSnapshotMatches(snap, "2026-12-21", "2027-01-10", "primary"),
    false,
  );
});
