// node --test scripts/calendar-time.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  defaultEndFromStart,
  defaultStorageEndFromStart,
  familyWallClockFromBoardTime,
  googleTimedDateTime,
  toFamilyLocalDateTime,
  toFamilyStorageDateTime,
} from "../src/lib/calendar-time.ts";

test("toFamilyLocalDateTime keeps wall-clock and strips mistaken Z/offsets", () => {
  assert.equal(toFamilyLocalDateTime("2026-11-14T09:00"), "2026-11-14T09:00:00");
  assert.equal(toFamilyLocalDateTime("2026-11-14T09:00:00"), "2026-11-14T09:00:00");
  assert.equal(toFamilyLocalDateTime("2026-11-14T09:00:00Z"), "2026-11-14T09:00:00");
  assert.equal(toFamilyLocalDateTime("2026-11-14T09:00:00-08:00"), "2026-11-14T09:00:00");
  assert.equal(toFamilyLocalDateTime("2026-11-14T09:00:00.000+00:00"), "2026-11-14T09:00:00");
  assert.throws(() => toFamilyLocalDateTime("Nov 14 9am"));
});

test("defaultEndFromStart adds one hour and rolls past midnight", () => {
  assert.equal(defaultEndFromStart("2026-11-14T09:00"), "2026-11-14T10:00:00");
  assert.equal(defaultEndFromStart("2026-11-14T23:30"), "2026-11-15T00:30:00");
});

test("China 3pm in late December stores as 11pm previous day Pacific", () => {
  assert.equal(
    toFamilyStorageDateTime("2026-12-30T15:00", "Asia/Shanghai"),
    "2026-12-29T23:00:00",
  );
  assert.equal(
    defaultStorageEndFromStart("2026-12-30T15:00", "Asia/Shanghai"),
    "2026-12-30T00:00:00",
  );
});

test("board ISO instants convert to Pacific wall-clock instead of stripping Z", () => {
  // 3pm Shanghai = 07:00 UTC = 11pm previous day Pacific in December.
  assert.equal(
    familyWallClockFromBoardTime("2026-12-30T07:00:00.000Z"),
    "2026-12-29T23:00:00",
  );
  assert.deepEqual(googleTimedDateTime("2026-12-30T07:00:00.000Z"), {
    dateTime: "2026-12-29T23:00:00",
    timeZone: "America/Los_Angeles",
  });
  assert.equal(
    familyWallClockFromBoardTime("2026-12-30T15:00"),
    "2026-12-30T15:00:00",
  );
});

test("Pacific agent times still strip a mistaken Z", () => {
  assert.equal(
    toFamilyStorageDateTime("2026-11-14T09:00:00Z", "America/Los_Angeles"),
    "2026-11-14T09:00:00",
  );
});
