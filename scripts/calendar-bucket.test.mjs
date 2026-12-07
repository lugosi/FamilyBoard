/**
 * Compact calendar day bucketing — mirrors `bucketCompactEventsByDayKeys`
 * in calendar-layout without importing that module (it pulls display-timezone
 * without a .ts suffix, which node --test cannot resolve).
 */
import test from "node:test";
import assert from "node:assert/strict";

function dateKeyLocal(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseLocalDateKey(key) {
  const [y, mo, da] = key.split("-").map(Number);
  return new Date(y, mo - 1, da);
}

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function getEventBounds(ev) {
  if (ev.start?.dateTime) {
    const start = new Date(ev.start.dateTime);
    const end = ev.end?.dateTime
      ? new Date(ev.end.dateTime)
      : new Date(start.getTime() + 60 * 60 * 1000);
    return { kind: "timed", start, end };
  }
  if (ev.start?.date) {
    return {
      kind: "allday",
      startKey: ev.start.date,
      endExclusiveKey:
        ev.end?.date ?? dateKeyLocal(addDays(parseLocalDateKey(ev.start.date), 1)),
    };
  }
  return null;
}

function eventOverlapsLocalDay(ev, day) {
  const b = getEventBounds(ev);
  if (!b) return false;
  const key = dateKeyLocal(day);
  if (b.kind === "allday") {
    return b.startKey <= key && key < b.endExclusiveKey;
  }
  const day0 = startOfDay(day);
  const day1 = addDays(day0, 1);
  return b.start < day1 && b.end > day0;
}

function timedEventsForCompactDay(events, day) {
  const out = [];
  for (const ev of events) {
    if (ev.status === "cancelled") continue;
    const b = getEventBounds(ev);
    if (!b || b.kind !== "timed") continue;
    if (eventOverlapsLocalDay(ev, day)) out.push(ev);
  }
  out.sort(
    (a, c) =>
      new Date(a.start?.dateTime ?? 0).getTime() -
      new Date(c.start?.dateTime ?? 0).getTime(),
  );
  return out;
}

function allDayEventsForCompactDay(events, day) {
  const out = [];
  for (const ev of events) {
    if (ev.status === "cancelled") continue;
    const b = getEventBounds(ev);
    if (!b || b.kind !== "allday") continue;
    if (!eventOverlapsLocalDay(ev, day)) continue;
    out.push(ev);
  }
  out.sort((a, c) => {
    const ak = a.start?.date ?? "";
    const ck = c.start?.date ?? "";
    if (ak !== ck) return ak.localeCompare(ck);
    return (a.summary ?? "")
      .toLowerCase()
      .localeCompare((c.summary ?? "").toLowerCase());
  });
  return out;
}

/** Mirror of calendar-layout.bucketCompactEventsByDayKeys (local TZ path). */
function bucketCompactEventsByDayKeys(events, dayKeys) {
  const daySet = new Set(dayKeys);
  const map = new Map();
  for (const key of dayKeys) map.set(key, { allDay: [], timed: [] });
  if (!dayKeys.length || !events.length) return map;

  const firstKey = dayKeys[0];
  const lastKey = dayKeys[dayKeys.length - 1];

  for (const ev of events) {
    if (ev.status === "cancelled") continue;
    const b = getEventBounds(ev);
    if (!b) continue;

    if (b.kind === "allday") {
      if (b.endExclusiveKey <= firstKey || b.startKey > lastKey) continue;
      let cur = startOfDay(parseLocalDateKey(b.startKey));
      const end = startOfDay(parseLocalDateKey(b.endExclusiveKey));
      let guard = 0;
      while (cur.getTime() < end.getTime() && guard++ < 62) {
        const key = dateKeyLocal(cur);
        if (daySet.has(key)) map.get(key).allDay.push(ev);
        cur = addDays(cur, 1);
      }
      continue;
    }

    const startKey = dateKeyLocal(b.start);
    const endProbe = new Date(b.end.getTime() - 1);
    const endKey = dateKeyLocal(endProbe);
    if (endKey < firstKey || startKey > lastKey) continue;

    let cur = startOfDay(parseLocalDateKey(startKey));
    const last = startOfDay(parseLocalDateKey(endKey));
    let guard = 0;
    while (cur.getTime() <= last.getTime() && guard++ < 62) {
      const key = dateKeyLocal(cur);
      if (daySet.has(key) && eventOverlapsLocalDay(ev, cur)) {
        map.get(key).timed.push(ev);
      }
      cur = addDays(cur, 1);
    }
  }

  for (const bucket of map.values()) {
    if (bucket.allDay.length > 1) {
      bucket.allDay.sort((a, c) => {
        const ak = a.start?.date ?? "";
        const ck = c.start?.date ?? "";
        if (ak !== ck) return ak.localeCompare(ck);
        return (a.summary ?? "")
          .toLowerCase()
          .localeCompare((c.summary ?? "").toLowerCase());
      });
    }
    if (bucket.timed.length > 1) {
      bucket.timed.sort(
        (a, c) =>
          new Date(a.start?.dateTime ?? 0).getTime() -
          new Date(c.start?.dateTime ?? 0).getTime(),
      );
    }
  }
  return map;
}

test("bucketCompactEventsByDayKeys matches per-day filters for mixed events", () => {
  const monday = startOfDay(new Date(2026, 11, 7)); // Mon Dec 7 2026
  const dayKeys = [];
  for (let w = 0; w < 3; w++) {
    for (let i = 0; i < 7; i++) {
      dayKeys.push(dateKeyLocal(addDays(monday, w * 7 + i)));
    }
  }

  const events = [
    {
      id: "all-1",
      summary: "Holiday",
      start: { date: "2026-12-08" },
      end: { date: "2026-12-09" },
    },
    {
      id: "all-multi",
      summary: "Trip",
      start: { date: "2026-12-10" },
      end: { date: "2026-12-13" },
    },
    {
      id: "timed-1",
      summary: "Soccer",
      start: { dateTime: "2026-12-09T16:00:00" },
      end: { dateTime: "2026-12-09T17:00:00" },
    },
    {
      id: "timed-2",
      summary: "Dinner",
      start: { dateTime: "2026-12-09T18:30:00" },
      end: { dateTime: "2026-12-09T20:00:00" },
    },
    {
      id: "cancelled",
      status: "cancelled",
      summary: "Nope",
      start: { dateTime: "2026-12-09T12:00:00" },
      end: { dateTime: "2026-12-09T13:00:00" },
    },
    {
      id: "outside",
      summary: "Next month",
      start: { dateTime: "2027-01-05T10:00:00" },
      end: { dateTime: "2027-01-05T11:00:00" },
    },
  ];

  const bucketed = bucketCompactEventsByDayKeys(events, dayKeys);

  for (const key of dayKeys) {
    const day = parseLocalDateKey(key);
    const expectedAll = allDayEventsForCompactDay(events, day).map((e) => e.id);
    const expectedTimed = timedEventsForCompactDay(events, day).map((e) => e.id);
    const got = bucketed.get(key);
    assert.ok(got, `missing bucket ${key}`);
    assert.deepEqual(
      got.allDay.map((e) => e.id),
      expectedAll,
      `all-day mismatch ${key}`,
    );
    assert.deepEqual(
      got.timed.map((e) => e.id),
      expectedTimed,
      `timed mismatch ${key}`,
    );
  }

  assert.equal(bucketed.get("2026-12-08")?.allDay.map((e) => e.id).join(), "all-1");
  assert.deepEqual(bucketed.get("2026-12-09")?.timed.map((e) => e.id), [
    "timed-1",
    "timed-2",
  ]);
  assert.deepEqual(bucketed.get("2026-12-11")?.allDay.map((e) => e.id), [
    "all-multi",
  ]);
});

test("bucketCompactEventsByDayKeys is empty-safe", () => {
  const map = bucketCompactEventsByDayKeys([], ["2026-12-07"]);
  assert.deepEqual(map.get("2026-12-07"), { allDay: [], timed: [] });
});
