import type { calendar_v3 } from "googleapis";
import {
  addDateKeyDays,
  dateKeyInTimeZone,
  dateKeySpanDays,
  formatTimeInZone,
  startOfWeekMondayDateKey,
  zonedDateTime,
  zonedMidnight,
} from "./display-timezone";

export type GEvent = calendar_v3.Schema$Event;

/** Local calendar week starting Monday (ISO-style). */
export function startOfWeekMonday(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay(); // 0 Sun … 6 Sat
  const daysSinceMonday = day === 0 ? 6 : day - 1;
  x.setDate(x.getDate() - daysSinceMonday);
  return x;
}

export function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function dateKeyLocal(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseLocalDateKey(key: string): Date {
  const [y, mo, da] = key.split("-").map(Number);
  return new Date(y, mo - 1, da);
}

export type EventBounds =
  | { kind: "timed"; start: Date; end: Date }
  | { kind: "allday"; startKey: string; endExclusiveKey: string };

export function getEventBounds(ev: GEvent): EventBounds | null {
  if (ev.start?.dateTime) {
    const start = new Date(ev.start.dateTime);
    const end = ev.end?.dateTime
      ? new Date(ev.end.dateTime)
      : new Date(start.getTime() + 60 * 60 * 1000);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return null;
    return { kind: "timed", start, end };
  }
  if (ev.start?.date) {
    const startKey = ev.start.date;
    const endExclusiveKey =
      ev.end?.date ?? dateKeyLocal(addDays(parseLocalDateKey(startKey), 1));
    return { kind: "allday", startKey, endExclusiveKey };
  }
  return null;
}

const MS_DAY = 86400000;

export function enumerateWeekStarts(rangeFrom: Date, rangeTo: Date): Date[] {
  const first = startOfWeekMonday(rangeFrom);
  const last = startOfWeekMonday(rangeTo);
  const out: Date[] = [];
  for (let t = first.getTime(); t <= last.getTime(); t += 7 * MS_DAY) {
    out.push(new Date(t));
  }
  return out;
}

export type CalendarRangeKeys = { fromKey: string; toInclusiveKey: string };

/** True when `dateKey` (YYYY-MM-DD) falls inside the inclusive range keys. */
export function rangeCoversDateKey(
  keys: CalendarRangeKeys,
  dateKey: string,
): boolean {
  return dateKey >= keys.fromKey && dateKey <= keys.toInclusiveKey;
}

/**
 * Events that overlap a local calendar day (display timezone when given).
 * Used to derive the Today strip from the already-fetched range without a
 * second Google Calendar round-trip.
 */
export function eventsOverlappingLocalDay<T extends GEvent>(
  events: T[],
  day: Date,
  timeZone?: string,
): T[] {
  return events.filter(
    (ev) =>
      ev.status !== "cancelled" && eventOverlapsLocalDay(ev, day, timeZone),
  );
}

/** Default span for “this week” home view: N full weeks starting Monday of the current week. */
export const DEFAULT_HOME_CALENDAR_WEEKS = 3;

export function defaultCalendarRangeKeys(
  weeksAhead = 4,
  timeZone?: string,
): CalendarRangeKeys {
  const now = new Date();
  const todayKey = timeZone ? dateKeyInTimeZone(now, timeZone) : dateKeyLocal(now);
  const fromKey = startOfWeekMondayDateKey(todayKey);
  return {
    fromKey,
    toInclusiveKey: addDateKeyDays(fromKey, 7 * weeksAhead - 1),
  };
}

/** True when the range is exactly N full weeks starting on a Monday (home board view). */
export function isDefaultWeeksRange(
  keys: CalendarRangeKeys,
  weeks = DEFAULT_HOME_CALENDAR_WEEKS,
): boolean {
  if (startOfWeekMondayDateKey(keys.fromKey) !== keys.fromKey) return false;
  return dateKeySpanDays(keys.fromKey, keys.toInclusiveKey) === 7 * weeks - 1;
}

/** Monday of the week containing `d` through last local day of that calendar month. */
export function calendarMonthRangeKeys(year: number, monthIndex: number): CalendarRangeKeys {
  const first = new Date(year, monthIndex, 1);
  const last = new Date(year, monthIndex + 1, 0);
  first.setHours(0, 0, 0, 0);
  last.setHours(0, 0, 0, 0);
  const weekStart = startOfWeekMonday(first);
  weekStart.setHours(0, 0, 0, 0);
  return {
    fromKey: dateKeyLocal(weekStart),
    toInclusiveKey: dateKeyLocal(last),
  };
}

export function midpointOfRangeKeys(keys: CalendarRangeKeys): Date {
  const a = startOfDay(parseLocalDateKey(keys.fromKey));
  const b = startOfDay(parseLocalDateKey(keys.toInclusiveKey));
  return new Date(Math.floor((a.getTime() + b.getTime()) / 2));
}

/** Move the visible calendar month backward or forward (based on range midpoint). */
export function shiftCalendarRangeByMonth(
  keys: CalendarRangeKeys,
  deltaMonths: number,
): CalendarRangeKeys {
  const mid = midpointOfRangeKeys(keys);
  const t = new Date(mid.getFullYear(), mid.getMonth() + deltaMonths, 1);
  return calendarMonthRangeKeys(t.getFullYear(), t.getMonth());
}

export function rangeKeysToIso(
  keys: CalendarRangeKeys,
  timeZone?: string,
): { from: string; to: string } {
  return rangeFromPicker(keys.fromKey, keys.toInclusiveKey, timeZone);
}

export function rangeFromPicker(
  fromYmd: string,
  toYmd: string,
  timeZone?: string,
): { from: string; to: string } {
  if (timeZone) {
    const startKey = fromYmd <= toYmd ? fromYmd : toYmd;
    const endKey = fromYmd <= toYmd ? toYmd : fromYmd;
    return {
      from: zonedMidnight(startKey, timeZone).toISOString(),
      to: zonedMidnight(addDateKeyDays(endKey, 1), timeZone).toISOString(),
    };
  }
  const a = startOfDay(parseLocalDateKey(fromYmd));
  const b = startOfDay(parseLocalDateKey(toYmd));
  if (b.getTime() < a.getTime()) {
    return { from: b.toISOString(), to: addDays(a, 1).toISOString() };
  }
  return { from: a.toISOString(), to: addDays(b, 1).toISOString() };
}

/** Instant that falls on `dateKey` in the display zone (for day-cell event lookup). */
export function dateForDisplayDay(dateKey: string, timeZone?: string): Date {
  return timeZone ? zonedMidnight(dateKey, timeZone) : parseLocalDateKey(dateKey);
}

export function dateKeyForWeekIndex(weekStart: Date, dayIndex: number): string {
  return addDateKeyDays(dateKeyLocal(weekStart), dayIndex);
}

function utcNoonForDateKey(dateKey: string): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12));
}

export function formatDateKeyWeekday(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    timeZone: "UTC",
  }).format(utcNoonForDateKey(dateKey));
}

export function formatDateKeyMonthDay(dateKey: string): string {
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(utcNoonForDateKey(dateKey));
}

export function isWeekendDateKey(dateKey: string): boolean {
  const utcDay = utcNoonForDateKey(dateKey).getUTCDay();
  return utcDay === 0 || utcDay === 6;
}

export function eventOverlapsLocalDay(
  ev: GEvent,
  day: Date,
  timeZone?: string,
): boolean {
  const b = getEventBounds(ev);
  if (!b) return false;
  const key = timeZone ? dateKeyInTimeZone(day, timeZone) : dateKeyLocal(day);
  if (b.kind === "allday") {
    return b.startKey <= key && key < b.endExclusiveKey;
  }
  if (timeZone) {
    const day0 = zonedMidnight(key, timeZone);
    const nextKey = dateKeyLocal(addDays(parseLocalDateKey(key), 1));
    const day1 = zonedMidnight(nextKey, timeZone);
    return b.start < day1 && b.end > day0;
  }
  const day0 = startOfDay(day);
  const day1 = addDays(day0, 1);
  return b.start < day1 && b.end > day0;
}

/** Inclusive local YYYY-MM-DD keys the event occupies (for per-day weather). */
export function eventInclusiveDateKeys(ev: GEvent): string[] {
  const b = getEventBounds(ev);
  if (!b) return [];
  if (b.kind === "allday") {
    const out: string[] = [];
    let d = startOfDay(parseLocalDateKey(b.startKey));
    const end = startOfDay(parseLocalDateKey(b.endExclusiveKey));
    while (d.getTime() < end.getTime()) {
      out.push(dateKeyLocal(d));
      d = addDays(d, 1);
      if (out.length > 62) break;
    }
    return out;
  }
  const out: string[] = [];
  let d = startOfDay(b.start);
  const endProbe = addDays(startOfDay(b.end), 1);
  while (d.getTime() < endProbe.getTime()) {
    if (eventOverlapsLocalDay(ev, d)) out.push(dateKeyLocal(d));
    d = addDays(d, 1);
    if (out.length > 62) break;
  }
  return out;
}

/**
 * Local window for the Today strip on the calendar.
 * Starts at 8:00am. Runs through the 8pm hour (anything that starts before 9:00pm),
 * so an 8:00pm or 8:15pm class is kept. A 9:00pm event is not.
 */
export const TODAY_SNAPSHOT_START_HOUR = 8;
export const TODAY_SNAPSHOT_END_HOUR = 21;

/**
 * Timed event for the Today strip, or null when it misses the window.
 * Returned instants are the event's real start and end (not clipped to 8:00pm),
 * so an 8:00–9:00pm class keeps both times.
 */
export function todaySnapshotTimedBounds(
  ev: GEvent,
  day: Date,
  timeZone?: string,
): { start: Date; end: Date } | null {
  const b = getEventBounds(ev);
  if (!b || b.kind !== "timed") return null;
  let windowStart: Date;
  let windowEnd: Date;
  if (timeZone) {
    const key = dateKeyInTimeZone(day, timeZone);
    windowStart = zonedDateTime(key, timeZone, TODAY_SNAPSHOT_START_HOUR, 0, 0);
    windowEnd = zonedDateTime(key, timeZone, TODAY_SNAPSHOT_END_HOUR, 0, 0);
  } else {
    windowStart = startOfDay(day);
    windowStart.setHours(TODAY_SNAPSHOT_START_HOUR, 0, 0, 0);
    windowEnd = startOfDay(day);
    windowEnd.setHours(TODAY_SNAPSHOT_END_HOUR, 0, 0, 0);
  }
  if (b.end <= windowStart || b.start >= windowEnd) return null;
  return { start: b.start, end: b.end };
}

/** Timed events on this calendar day, sorted by start time. */
export function timedEventsForCompactDay(
  events: GEvent[],
  day: Date,
  timeZone?: string,
): GEvent[] {
  const out: GEvent[] = [];
  for (const ev of events) {
    if (ev.status === "cancelled") continue;
    const b = getEventBounds(ev);
    if (!b || b.kind !== "timed") continue;
    if (eventOverlapsLocalDay(ev, day, timeZone)) out.push(ev);
  }
  out.sort(
    (a, b) =>
      new Date(a.start?.dateTime ?? 0).getTime() -
      new Date(b.start?.dateTime ?? 0).getTime(),
  );
  return out;
}

/** All-day events on this calendar day, sorted by start date then title. */
export function allDayEventsForCompactDay(
  events: GEvent[],
  day: Date,
  timeZone?: string,
): GEvent[] {
  const out: Array<{ ev: GEvent; startKey: string; summary: string }> = [];
  for (const ev of events) {
    if (ev.status === "cancelled") continue;
    const b = getEventBounds(ev);
    if (!b || b.kind !== "allday") continue;
    if (!eventOverlapsLocalDay(ev, day, timeZone)) continue;
    out.push({
      ev,
      startKey: b.startKey,
      summary: (ev.summary ?? "").toLowerCase(),
    });
  }
  out.sort((a, b) => {
    if (a.startKey !== b.startKey) return a.startKey.localeCompare(b.startKey);
    return a.summary.localeCompare(b.summary);
  });
  return out.map((x) => x.ev);
}

export type CompactDayBucket = {
  allDay: GEvent[];
  timed: GEvent[];
};

/**
 * Bucket events into local day keys for a compact multi-week grid.
 * Single pass over events (plus short multi-day spans) instead of
 * filtering the full list once per day cell (O(days × N)).
 */
export function bucketCompactEventsByDayKeys(
  events: GEvent[],
  dayKeys: string[],
  timeZone?: string,
): Map<string, CompactDayBucket> {
  const daySet = new Set(dayKeys);
  const map = new Map<string, CompactDayBucket>();
  for (const key of dayKeys) {
    map.set(key, { allDay: [], timed: [] });
  }
  if (!dayKeys.length || !events.length) return map;

  const firstKey = dayKeys[0]!;
  const lastKey = dayKeys[dayKeys.length - 1]!;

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
        if (daySet.has(key)) {
          map.get(key)!.allDay.push(ev);
        }
        cur = addDays(cur, 1);
      }
      continue;
    }

    // Timed: walk local days the event overlaps within the visible range.
    const startKey = timeZone
      ? dateKeyInTimeZone(b.start, timeZone)
      : dateKeyLocal(b.start);
    const endProbe = new Date(b.end.getTime() - 1);
    const endKey = timeZone
      ? dateKeyInTimeZone(endProbe, timeZone)
      : dateKeyLocal(endProbe);
    if (endKey < firstKey || startKey > lastKey) continue;

    let cur = startOfDay(parseLocalDateKey(startKey));
    const last = startOfDay(parseLocalDateKey(endKey));
    let guard = 0;
    while (cur.getTime() <= last.getTime() && guard++ < 62) {
      const key = dateKeyLocal(cur);
      if (daySet.has(key) && eventOverlapsLocalDay(ev, cur, timeZone)) {
        map.get(key)!.timed.push(ev);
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

export type AllDayBarInWeek = {
  event: GEvent;
  startCol: number;
  endCol: number;
  lane: number;
};

/** Clip all-day event to Mon–Sun columns 0–6 for this week. */
export function clipAllDayBarToWeek(
  ev: GEvent,
  weekStartMonday: Date,
): { startCol: number; endCol: number } | null {
  const b = getEventBounds(ev);
  if (!b || b.kind !== "allday") return null;
  const ws = startOfDay(weekStartMonday);
  const weekLast = addDays(ws, 6);
  const weekStartKey = dateKeyLocal(ws);
  const weekEndExcl = dateKeyLocal(addDays(ws, 7));

  const lastInclusiveKey = dateKeyLocal(
    addDays(parseLocalDateKey(b.endExclusiveKey), -1),
  );

  const firstKey =
    b.startKey > weekStartKey ? b.startKey : weekStartKey;
  const lastKey =
    lastInclusiveKey < dateKeyLocal(weekLast)
      ? lastInclusiveKey
      : dateKeyLocal(weekLast);

  if (firstKey >= weekEndExcl || lastKey < weekStartKey || firstKey > lastKey) {
    return null;
  }

  const startCol = Math.max(
    0,
    Math.round(
      (parseLocalDateKey(firstKey).getTime() - ws.getTime()) / MS_DAY,
    ),
  );
  const endCol = Math.min(
    6,
    Math.round(
      (parseLocalDateKey(lastKey).getTime() - ws.getTime()) / MS_DAY,
    ),
  );
  if (startCol > endCol) return null;
  return { startCol, endCol };
}

function assignBarLanes(
  bars: { event: GEvent; startCol: number; endCol: number }[],
): AllDayBarInWeek[] {
  const sorted = [...bars].sort((a, b) => a.startCol - b.startCol);
  const laneEnds: number[] = [];
  const out: AllDayBarInWeek[] = [];
  for (const bar of sorted) {
    let lane = laneEnds.findIndex((end) => bar.startCol > end);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(bar.endCol);
    } else {
      laneEnds[lane] = bar.endCol;
    }
    out.push({ ...bar, lane });
  }
  return out;
}

export function layoutAllDayBarsForWeek(
  events: GEvent[],
  weekStartMonday: Date,
): AllDayBarInWeek[] {
  const raw: { event: GEvent; startCol: number; endCol: number }[] = [];
  for (const ev of events) {
    const clipped = clipAllDayBarToWeek(ev, weekStartMonday);
    if (clipped) raw.push({ event: ev, ...clipped });
  }
  return assignBarLanes(raw);
}

export function displayInstantForTimedOnDay(
  ev: GEvent,
  day: Date,
  timeZone?: string,
): Date {
  const b = getEventBounds(ev);
  if (!b || b.kind !== "timed") return startOfDay(day);
  if (timeZone) {
    const key = dateKeyInTimeZone(day, timeZone);
    const day0 = zonedMidnight(key, timeZone);
    return new Date(Math.max(b.start.getTime(), day0.getTime()));
  }
  const day0 = startOfDay(day);
  return new Date(Math.max(b.start.getTime(), day0.getTime()));
}

/** Reuse Intl formatters — constructing one per timed chip on a dense grid is costly. */
const compactTimeFormatters = new Map<string, Intl.DateTimeFormat>();

function compactTimeFormatter(timeZone: string): Intl.DateTimeFormat {
  let fmt = compactTimeFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour: "numeric",
      minute: "2-digit",
      hour12: true,
    });
    compactTimeFormatters.set(timeZone, fmt);
  }
  return fmt;
}

export function formatCompactTime(d: Date, timeZone?: string): string {
  if (timeZone) {
    const parts = compactTimeFormatter(timeZone).formatToParts(d);
    const hour = parts.find((p) => p.type === "hour")?.value ?? "";
    const minute = parts.find((p) => p.type === "minute")?.value ?? "00";
    const dayPeriod = (
      parts.find((p) => p.type === "dayPeriod")?.value ?? ""
    ).toLowerCase();
    if (!hour) return formatTimeInZone(d, timeZone);
    if (minute === "00") return `${hour}${dayPeriod}`;
    return `${hour}:${minute}${dayPeriod}`;
  }
  const mins = d.getHours() * 60 + d.getMinutes();
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const ap = h24 >= 12 ? "pm" : "am";
  let h12 = h24 % 12;
  if (h12 === 0) h12 = 12;
  if (m === 0) return `${h12}${ap}`;
  return `${h12}:${String(m).padStart(2, "0")}${ap}`;
}

export function eventColorClass(summary: string | null | undefined): string {
  const palette = [
    "bg-sky-600/90 border-sky-400/40",
    "bg-violet-600/90 border-violet-400/40",
    "bg-emerald-600/90 border-emerald-400/40",
    "bg-amber-600/90 border-amber-400/40",
    "bg-rose-600/90 border-rose-400/40",
    "bg-cyan-600/90 border-cyan-400/40",
  ];
  let h = 0;
  const s = summary ?? "";
  for (let i = 0; i < s.length; i++) h = (h + s.charCodeAt(i) * (i + 1)) % 997;
  return palette[h % palette.length]!;
}

export function eventColorDotClass(summary: string | null | undefined): string {
  const palette = [
    "bg-teal-400",
    "bg-violet-400",
    "bg-sky-400",
    "bg-amber-400",
    "bg-rose-400",
    "bg-cyan-400",
  ];
  let h = 0;
  const s = summary ?? "";
  for (let i = 0; i < s.length; i++) h = (h + s.charCodeAt(i) * (i + 1)) % 997;
  return palette[h % palette.length]!;
}

/** Muted horizontal bars (all-day) similar to Google month view. */
export function eventBarClass(summary: string | null | undefined): string {
  const palette = [
    "bg-teal-800/90 text-white border border-teal-600/40",
    "bg-violet-800/90 text-white border border-violet-600/40",
    "bg-sky-800/90 text-white border border-sky-600/40",
    "bg-amber-800/90 text-white border border-amber-600/40",
    "bg-rose-800/90 text-white border border-rose-600/40",
    "bg-cyan-800/90 text-white border border-cyan-600/40",
  ];
  let h = 0;
  const s = summary ?? "";
  for (let i = 0; i < s.length; i++) h = (h + s.charCodeAt(i) * (i + 1)) % 997;
  return palette[h % palette.length]!;
}
