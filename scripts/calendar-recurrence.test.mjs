// node --test scripts/calendar-recurrence.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildEventRecurrence,
  weekdayCodeFromDateKey,
} from "../src/lib/calendar-recurrence.ts";

const TZ = "America/Los_Angeles";

test("weekday of a date key", () => {
  assert.equal(weekdayCodeFromDateKey("2026-12-01"), "TU");
  assert.equal(weekdayCodeFromDateKey("2026-12-06"), "SU");
});

test("weekly repeat uses the start weekday and a readable phrase", () => {
  const built = buildEventRecurrence(
    { repeat: "weekly" },
    { start: "2026-12-01T16:00", allDay: false, timeZone: TZ },
  );
  assert.equal(built?.rules[0], "RRULE:FREQ=WEEKLY;BYDAY=TU");
  assert.equal(built?.description, "every Tuesday");
});

test("named days, interval, and count", () => {
  const built = buildEventRecurrence(
    { repeat: "Weekly", interval: 2, byDay: ["tuesday", "TH"], count: "8" },
    { start: "2026-12-01T16:00:00", allDay: false, timeZone: TZ },
  );
  assert.equal(built?.rules[0], "RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=TU,TH;COUNT=8");
  assert.equal(built?.description, "every 2 weeks on Tuesday and Thursday for 8 times");
});

test("weekdays and daily", () => {
  const weekdays = buildEventRecurrence(
    { repeat: "weekdays" },
    { start: "2026-12-01", allDay: true, timeZone: TZ },
  );
  assert.equal(weekdays?.rules[0], "RRULE:FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR");
  assert.equal(weekdays?.description, "every weekday");

  const daily = buildEventRecurrence(
    { repeat: "daily", interval: 2 },
    { start: "2026-12-01T09:00", allDay: false, timeZone: TZ },
  );
  assert.equal(daily?.rules[0], "RRULE:FREQ=DAILY;INTERVAL=2");
  assert.equal(daily?.description, "every 2 days");
});

test("all-day until is a date and timed until is Pacific converted to UTC", () => {
  const allDay = buildEventRecurrence(
    { repeat: "monthly", until: "2026-12-31" },
    { start: "2026-12-01", allDay: true, timeZone: TZ },
  );
  assert.equal(allDay?.rules[0], "RRULE:FREQ=MONTHLY;UNTIL=20261231");

  const winter = buildEventRecurrence(
    { repeat: "weekly", until: "2026-12-31" },
    { start: "2026-12-01T09:00", allDay: false, timeZone: TZ },
  );
  assert.equal(winter?.rules[0], "RRULE:FREQ=WEEKLY;BYDAY=TU;UNTIL=20261231T170000Z");

  const summer = buildEventRecurrence(
    { repeat: "yearly", until: "2027-07-15" },
    { start: "2026-07-15T09:00", allDay: false, timeZone: TZ },
  );
  assert.equal(summer?.rules[0], "RRULE:FREQ=YEARLY;UNTIL=20270715T160000Z");
});

test("a UTC instant uses the Pacific calendar day", () => {
  const built = buildEventRecurrence(
    { repeat: "weekly" },
    { start: "2026-12-02T01:00:00.000Z", allDay: false, timeZone: TZ },
  );
  assert.equal(built?.rules[0], "RRULE:FREQ=WEEKLY;BYDAY=TU");
});

test("rejects conflicting or unknown repeat settings", () => {
  assert.throws(
    () =>
      buildEventRecurrence(
        { repeat: "daily", until: "2026-12-31", count: 3 },
        { start: "2026-12-01T09:00", allDay: false, timeZone: TZ },
      ),
    /until or count/,
  );
  assert.throws(
    () =>
      buildEventRecurrence(
        { repeat: "daily", until: "2026-11-01" },
        { start: "2026-12-01T09:00", allDay: false, timeZone: TZ },
      ),
    /on or after/,
  );
  assert.throws(
    () =>
      buildEventRecurrence(
        { repeat: "hourly" },
        { start: "2026-12-01T09:00", allDay: false, timeZone: TZ },
      ),
    /repeat must be/,
  );
  assert.equal(
    buildEventRecurrence(
      { repeat: "none" },
      { start: "2026-12-01T09:00", allDay: false, timeZone: TZ },
    ),
    null,
  );
});

test("a missing repeat is a one-time event", () => {
  assert.equal(
    buildEventRecurrence(
      undefined,
      { start: "2026-12-01T09:00", allDay: false, timeZone: TZ },
    ),
    null,
  );
});
