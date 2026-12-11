import test from "node:test";
import assert from "node:assert/strict";
import {
  eventInclusiveDateKeys,
  todaySnapshotTimedBounds,
} from "../src/lib/calendar-layout.ts";

test("all-day multi-day event lists each inclusive day", () => {
  const keys = eventInclusiveDateKeys({
    start: { date: "2026-11-10" },
    end: { date: "2026-11-13" }, // Google exclusive end
  });
  assert.deepEqual(keys, ["2026-11-10", "2026-11-11", "2026-11-12"]);
});

test("single all-day event is one day", () => {
  const keys = eventInclusiveDateKeys({
    start: { date: "2026-11-10" },
    end: { date: "2026-11-11" },
  });
  assert.deepEqual(keys, ["2026-11-10"]);
});

test("overnight timed event covers both local days", () => {
  const keys = eventInclusiveDateKeys({
    start: { dateTime: "2026-11-10T22:00:00" },
    end: { dateTime: "2026-11-11T02:00:00" },
  });
  assert.deepEqual(keys, ["2026-11-10", "2026-11-11"]);
});

test("today snapshot keeps an 8:00pm class and its real end", () => {
  const day = new Date(2026, 10, 30, 15, 0, 0);
  const bounds = todaySnapshotTimedBounds(
    {
      summary: "Math",
      start: { dateTime: "2026-11-30T20:00:00" },
      end: { dateTime: "2026-11-30T21:00:00" },
    },
    day,
  );
  assert.ok(bounds);
  assert.equal(bounds.start.getHours(), 20);
  assert.equal(bounds.start.getMinutes(), 0);
  assert.equal(bounds.end.getHours(), 21);
});

test("today snapshot keeps a class that starts during the 8pm hour", () => {
  const day = new Date(2026, 10, 30, 15, 0, 0);
  const bounds = todaySnapshotTimedBounds(
    {
      start: { dateTime: "2026-11-30T20:15:00" },
      end: { dateTime: "2026-11-30T21:15:00" },
    },
    day,
  );
  assert.ok(bounds);
  assert.equal(bounds.start.getHours(), 20);
  assert.equal(bounds.start.getMinutes(), 15);
  assert.equal(bounds.end.getHours(), 21);
  assert.equal(bounds.end.getMinutes(), 15);
});

test("today snapshot drops events that start at 9:00pm", () => {
  const day = new Date(2026, 10, 30, 15, 0, 0);
  const bounds = todaySnapshotTimedBounds(
    {
      start: { dateTime: "2026-11-30T21:00:00" },
      end: { dateTime: "2026-11-30T22:00:00" },
    },
    day,
  );
  assert.equal(bounds, null);
});

test("today snapshot drops events that end at or before 8:00am", () => {
  const day = new Date(2026, 10, 30, 15, 0, 0);
  const bounds = todaySnapshotTimedBounds(
    {
      start: { dateTime: "2026-11-30T07:00:00" },
      end: { dateTime: "2026-11-30T08:00:00" },
    },
    day,
  );
  assert.equal(bounds, null);
});

test("same-day timed event is one day", () => {
  const keys = eventInclusiveDateKeys({
    start: { dateTime: "2026-11-10T15:00:00" },
    end: { dateTime: "2026-11-10T16:00:00" },
  });
  assert.deepEqual(keys, ["2026-11-10"]);
});
