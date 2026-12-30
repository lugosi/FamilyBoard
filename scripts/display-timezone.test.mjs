import test from "node:test";
import assert from "node:assert/strict";
import {
  FAMILY_TIME_ZONE,
  addDateKeyDays,
  dateKeySpanDays,
  dateKeysInclusive,
  datetimeLocalForDateKey,
  datetimeLocalInZone,
  isFamilyDisplayZone,
  instantFromNaiveLocal,
  isoFromDatetimeLocalInZone,
  remapDatetimeLocalZone,
  resolveBoardChatTimeZone,
  resolveDisplayTimeZone,
  startOfWeekMondayDateKey,
} from "../src/lib/display-timezone.ts";

const winter = new Date("2026-01-15T20:00:00Z");
const summer = new Date("2026-07-15T20:00:00Z");

test("Pacific family zone includes LA and Vancouver, not Arizona or UTC", () => {
  assert.equal(isFamilyDisplayZone(FAMILY_TIME_ZONE, winter), true);
  assert.equal(isFamilyDisplayZone("America/Vancouver", winter), true);
  assert.equal(isFamilyDisplayZone("America/Phoenix", summer), false);
  assert.equal(isFamilyDisplayZone("UTC", winter), false);
  assert.equal(isFamilyDisplayZone("Europe/Paris", winter), false);
});

test("resolveDisplayTimeZone pins Pacific or uses the given browser zone", () => {
  assert.equal(resolveDisplayTimeZone(true), FAMILY_TIME_ZONE);
});

test("date-key week math stays on the civil calendar", () => {
  assert.equal(addDateKeyDays("2026-12-22", 1), "2026-12-23");
  assert.equal(startOfWeekMondayDateKey("2026-12-22"), "2026-12-21");
  assert.equal(dateKeySpanDays("2026-12-21", "2027-01-10"), 20);
  assert.deepEqual(dateKeysInclusive("2026-12-21", "2026-12-23"), [
    "2026-12-21",
    "2026-12-22",
    "2026-12-23",
  ]);
});

test("datetime-local round-trips in Pacific and Paris", () => {
  const instant = "2026-12-22T17:00:00.000Z";
  assert.equal(datetimeLocalInZone(instant, "America/Los_Angeles"), "2026-12-22T09:00");
  assert.equal(datetimeLocalInZone(instant, "Europe/Paris"), "2026-12-22T18:00");
  assert.equal(
    isoFromDatetimeLocalInZone("2026-12-22T09:00", "America/Los_Angeles"),
    instant,
  );
  assert.equal(
    isoFromDatetimeLocalInZone("2026-12-22T18:00", "Europe/Paris"),
    instant,
  );
  assert.equal(datetimeLocalForDateKey("2026-12-22", 9, 0), "2026-12-22T09:00");
});

test("datetime-local remaps between Shanghai and Pacific", () => {
  assert.equal(
    remapDatetimeLocalZone("2026-12-30T15:00", "Asia/Shanghai", "America/Los_Angeles"),
    "2026-12-29T23:00",
  );
  assert.equal(
    remapDatetimeLocalZone("2026-12-29T23:00", "America/Los_Angeles", "Asia/Shanghai"),
    "2026-12-30T15:00",
  );
});

test("board chat zone stays Pacific for family zones and honors Shanghai", () => {
  assert.equal(resolveBoardChatTimeZone("America/Los_Angeles"), "America/Los_Angeles");
  assert.equal(resolveBoardChatTimeZone("Asia/Shanghai"), "Asia/Shanghai");
  assert.equal(resolveBoardChatTimeZone("not-a-zone"), "America/Los_Angeles");
  assert.equal(resolveBoardChatTimeZone(undefined), "America/Los_Angeles");
  if (isFamilyDisplayZone("America/Vancouver")) {
    assert.equal(resolveBoardChatTimeZone("America/Vancouver"), "America/Los_Angeles");
  }
});

test("Open-Meteo sunrise stamps parse in the forecast zone", () => {
  const sunrise = instantFromNaiveLocal(
    "2026-12-22T07:21",
    "America/Los_Angeles",
  );
  assert.equal(sunrise?.toISOString(), "2026-12-22T15:21:00.000Z");
  const withSeconds = instantFromNaiveLocal(
    "2026-12-22T07:21:00",
    "America/Los_Angeles",
  );
  assert.equal(withSeconds?.toISOString(), "2026-12-22T15:21:00.000Z");
  const alreadyInstant = instantFromNaiveLocal(
    "2026-12-22T15:21:00.000Z",
    "America/Los_Angeles",
  );
  assert.equal(alreadyInstant?.toISOString(), "2026-12-22T15:21:00.000Z");
});
