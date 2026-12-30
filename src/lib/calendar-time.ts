// Pure calendar time helpers (no I/O) — unit-tested with plain Node.

/** Local wall-clock time without offset, e.g. 2026-11-10T15:00 or 2026-11-10T15:00:00. */
const LOCAL_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/;
const ISO_WITH_OFFSET =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

/** Family calendar storage zone. Recurring series expand in this zone. */
export const FAMILY_CALENDAR_TIME_ZONE = "America/Los_Angeles";

export function addDaysToDateKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function zoneOffsetMsAt(instant: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - Math.floor(instant.getTime() / 1000) * 1000;
}

/** Wall-clock YYYY-MM-DDTHH:mm:ss in `timeZone` as a Date instant. */
export function instantFromZonedWallClock(
  value: string,
  timeZone: string,
): Date {
  const local = value.trim();
  const m = local.match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/,
  );
  if (!m) {
    throw new Error("time must be a local date-time like 2026-11-10T15:00");
  }
  const dateKey = m[1]!;
  const hour = Number(m[2]);
  const minute = Number(m[3]);
  const second = Number(m[4] ?? 0);
  const [y, mo, d] = dateKey.split("-").map(Number);
  const guess = Date.UTC(y, mo - 1, d, hour, minute, second);
  const offset1 = zoneOffsetMsAt(new Date(guess), timeZone);
  const instant = guess - offset1;
  const offset2 = zoneOffsetMsAt(new Date(instant), timeZone);
  return new Date(guess - offset2);
}

/** Format an instant as YYYY-MM-DDTHH:mm:ss wall-clock in `timeZone`. */
export function wallClockInTimeZone(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instant);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}:${get("second")}`;
}

/**
 * Convert a real instant (ISO with Z or offset) to family Pacific wall-clock.
 * Google writes then send that naive datetime plus America/Los_Angeles.
 */
export function familyWallClockFromInstant(
  iso: string,
  familyTimeZone = FAMILY_CALENDAR_TIME_ZONE,
): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) {
    throw new Error("time must be an ISO instant with Z or an offset");
  }
  return wallClockInTimeZone(d, familyTimeZone);
}

/**
 * Board form / HTTP writes: ISO instants become Pacific wall-clock.
 * Naive datetimes stay Pacific wall-clock (legacy clients).
 */
export function familyWallClockFromBoardTime(
  value: string,
  familyTimeZone = FAMILY_CALENDAR_TIME_ZONE,
): string {
  const v = value.trim();
  if (ISO_WITH_OFFSET.test(v)) {
    return familyWallClockFromInstant(v, familyTimeZone);
  }
  return toFamilyLocalDateTime(v);
}

/** Unambiguous Google timed start/end: Pacific wall-clock + family timeZone. */
export function googleTimedDateTime(
  value: string,
  familyTimeZone = FAMILY_CALENDAR_TIME_ZONE,
): { dateTime: string; timeZone: string } {
  return {
    dateTime: familyWallClockFromBoardTime(value, familyTimeZone),
    timeZone: familyTimeZone,
  };
}

/**
 * Coerce tool input to a Pacific wall-clock string (no offset).
 * Models often append "Z" or an offset by mistake; we strip those and keep the
 * clock face the family meant (9:00 stays 9:00 in America/Los_Angeles).
 */
export function toFamilyLocalDateTime(value: string, field = "time"): string {
  const v = value.trim();
  if (LOCAL_DATE_TIME.test(v)) return v.length === 16 ? `${v}:00` : v;
  if (ISO_WITH_OFFSET.test(v)) {
    const stripped = v.replace(/\.\d+/, "").replace(/(Z|[+-]\d{2}:\d{2})$/, "");
    if (LOCAL_DATE_TIME.test(stripped)) {
      return stripped.length === 16 ? `${stripped}:00` : stripped;
    }
  }
  throw new Error(
    `${field} must be a local date-time like 2026-11-10T15:00 (Pacific, no Z/offset)`,
  );
}

/**
 * Interpret a tool time in `interpretTimeZone`, then store as Pacific wall-clock.
 * - Pacific interpret zone: same as toFamilyLocalDateTime (strip mistaken Z).
 * - Traveler zone: naive times are that zone's wall-clock; Z/offset is an instant.
 */
export function toFamilyStorageDateTime(
  value: string,
  interpretTimeZone: string,
  field = "time",
  familyTimeZone = FAMILY_CALENDAR_TIME_ZONE,
): string {
  const v = value.trim();
  if (!interpretTimeZone || interpretTimeZone === familyTimeZone) {
    return toFamilyLocalDateTime(v, field);
  }
  if (ISO_WITH_OFFSET.test(v)) {
    return familyWallClockFromInstant(v, familyTimeZone);
  }
  if (!LOCAL_DATE_TIME.test(v)) {
    throw new Error(
      `${field} must be a local date-time like 2026-11-10T15:00 (${interpretTimeZone}, no Z/offset)`,
    );
  }
  const naive = v.length === 16 ? `${v}:00` : v;
  const instant = instantFromZonedWallClock(naive, interpretTimeZone);
  return wallClockInTimeZone(instant, familyTimeZone);
}

/** Default end = start + 1 hour when the model omits the end. */
export function defaultEndFromStart(start: string): string {
  const local = toFamilyLocalDateTime(start, "start");
  const m = local.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) throw new Error("start must be a local date-time like 2026-11-10T15:00");
  let hh = Number(m[2]);
  const mm = Number(m[3]);
  let day = m[1];
  hh += 1;
  if (hh >= 24) {
    hh -= 24;
    day = addDaysToDateKey(day, 1);
  }
  return `${day}T${pad2(hh)}:${pad2(mm)}:00`;
}

/** Default end in the interpret zone, then convert both to Pacific storage. */
export function defaultStorageEndFromStart(
  start: string,
  interpretTimeZone: string,
  familyTimeZone = FAMILY_CALENDAR_TIME_ZONE,
): string {
  if (!interpretTimeZone || interpretTimeZone === familyTimeZone) {
    return defaultEndFromStart(start);
  }
  const v = start.trim();
  let startWall: string;
  if (ISO_WITH_OFFSET.test(v)) {
    startWall = wallClockInTimeZone(new Date(v), interpretTimeZone).slice(0, 16);
  } else if (LOCAL_DATE_TIME.test(v)) {
    startWall = v.slice(0, 16);
  } else {
    throw new Error(
      `start must be a local date-time like 2026-11-10T15:00 (${interpretTimeZone}, no Z/offset)`,
    );
  }
  const endInterpret = defaultEndFromStart(startWall);
  return toFamilyStorageDateTime(
    endInterpret,
    interpretTimeZone,
    "end",
    familyTimeZone,
  );
}

export function isDateKey(value: string): boolean {
  return DATE_KEY.test(value);
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}
