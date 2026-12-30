/**
 * Pure Google Calendar RRULE builder. No I/O.
 * Recurring timed events expand in the family zone (America/Los_Angeles).
 * A traveler's 3pm local start is stored as the matching Pacific wall-clock,
 * then the series repeats at that Pacific time so the home board stays stable.
 */

export const WEEKDAYS = ["MO", "TU", "WE", "TH", "FR", "SA", "SU"] as const;
export type WeekdayCode = (typeof WEEKDAYS)[number];

export const REPEAT_CHOICES = [
  "daily",
  "weekly",
  "weekdays",
  "monthly",
  "yearly",
] as const;
export type RepeatChoice = (typeof REPEAT_CHOICES)[number];

const DAY_LABEL: Record<WeekdayCode, string> = {
  MO: "Monday",
  TU: "Tuesday",
  WE: "Wednesday",
  TH: "Thursday",
  FR: "Friday",
  SA: "Saturday",
  SU: "Sunday",
};

const DAY_ALIASES: Record<string, WeekdayCode> = {
  mo: "MO",
  mon: "MO",
  monday: "MO",
  tu: "TU",
  tue: "TU",
  tues: "TU",
  tuesday: "TU",
  we: "WE",
  wed: "WE",
  wednesday: "WE",
  th: "TH",
  thu: "TH",
  thur: "TH",
  thurs: "TH",
  thursday: "TH",
  fr: "FR",
  fri: "FR",
  friday: "FR",
  sa: "SA",
  sat: "SA",
  saturday: "SA",
  su: "SU",
  sun: "SU",
  sunday: "SU",
};

export type RecurrenceInput = {
  repeat?: unknown;
  interval?: unknown;
  byDay?: unknown;
  /** Last day the event occurs, YYYY-MM-DD, inclusive. */
  until?: unknown;
  /** Number of occurrences. Not combined with until. */
  count?: unknown;
};

export type NormalizedRecurrence = {
  repeat: RepeatChoice;
  interval: number;
  byDay: WeekdayCode[];
  until?: string;
  count?: number;
};

const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;

export function weekdayCodeFromDateKey(dateKey: string): WeekdayCode | null {
  if (!DATE_KEY.test(dateKey)) return null;
  const [y, m, d] = dateKey.split("-").map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return WEEKDAYS[(utcDay + 6) % 7];
}

export function eventStartParts(
  start: string,
  timeZone: string,
): { dateKey: string; time?: string } {
  const value = start.trim();
  if (DATE_KEY.test(value)) return { dateKey: value };
  const wall = value.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::(\d{2}))?$/);
  if (wall) return { dateKey: wall[1], time: `${wall[2]}:${wall[3] ?? "00"}` };
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error("Event start must be a date or a time");
  }
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return {
    dateKey: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}:${get("second")}`,
  };
}

function parseRepeat(value: unknown): RepeatChoice | null {
  if (value == null || value === false) return null;
  const text = String(value).trim().toLowerCase();
  if (!text || text === "none" || text === "never" || text === "no") return null;
  if ((REPEAT_CHOICES as readonly string[]).includes(text)) return text as RepeatChoice;
  throw new Error(
    "repeat must be daily, weekly, weekdays, monthly, or yearly",
  );
}

function parseInterval(value: unknown): number {
  if (value == null || value === "") return 1;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(n) || n < 1 || n > 52) {
    throw new Error("interval must be a whole number from 1 to 52");
  }
  return n;
}

function parseCount(value: unknown): number | undefined {
  if (value == null || value === "") return undefined;
  const n = typeof value === "number" ? value : Number(String(value).trim());
  if (!Number.isInteger(n) || n < 1 || n > 366) {
    throw new Error("count must be a whole number from 1 to 366");
  }
  return n;
}

function parseUntil(value: unknown, startDateKey: string): string | undefined {
  if (value == null || value === "") return undefined;
  const text = String(value).trim().slice(0, 10);
  if (!DATE_KEY.test(text)) throw new Error("until must be YYYY-MM-DD");
  if (text < startDateKey) throw new Error("until must be on or after the start date");
  return text;
}

function parseByDay(value: unknown): WeekdayCode[] {
  if (value == null || value === "") return [];
  const raw = Array.isArray(value) ? value : String(value).split(/[, ]+/);
  const days: WeekdayCode[] = [];
  for (const item of raw) {
    const token = String(item).trim().toLowerCase();
    if (!token) continue;
    const code = DAY_ALIASES[token];
    if (!code) throw new Error(`Unknown day "${item}". Use MO, TU, WE, TH, FR, SA, SU.`);
    if (!days.includes(code)) days.push(code);
  }
  return WEEKDAYS.filter((code) => days.includes(code));
}

export function normalizeRecurrence(
  input: RecurrenceInput | null | undefined,
  startDateKey: string,
): NormalizedRecurrence | null {
  if (!input) return null;
  const repeat = parseRepeat(input.repeat);
  if (!repeat) return null;
  if (!DATE_KEY.test(startDateKey)) {
    throw new Error("Could not read the event start date");
  }
  const interval = parseInterval(input.interval);
  const until = parseUntil(input.until, startDateKey);
  const count = parseCount(input.count);
  if (until && count) throw new Error("Use until or count, not both");
  let byDay = parseByDay(input.byDay);
  if (repeat !== "weekly" && byDay.length > 0) {
    throw new Error("byDay is only for a weekly repeat");
  }
  if (repeat === "weekly" && byDay.length === 0) {
    const startDay = weekdayCodeFromDateKey(startDateKey);
    if (!startDay) throw new Error("Could not read the weekday of the start date");
    byDay = [startDay];
  }
  if (repeat === "weekdays") byDay = ["MO", "TU", "WE", "TH", "FR"];
  return { repeat, interval, byDay, until, count };
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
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
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(
    get("year"),
    get("month") - 1,
    get("day"),
    get("hour"),
    get("minute"),
    get("second"),
  );
  return asUtc - instant.getTime();
}

/** Local wall-clock on `dateKey` in `timeZone`, as UTC `YYYYMMDDTHHMMSSZ`. */
function untilUtcCompact(dateKey: string, time: string, timeZone: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const [hh, mm, ss] = time.split(":").map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, ss || 0);
  let utcMs = guess - zoneOffsetMs(new Date(guess), timeZone);
  utcMs = guess - zoneOffsetMs(new Date(utcMs), timeZone);
  const utc = new Date(utcMs);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${utc.getUTCFullYear()}${p(utc.getUTCMonth() + 1)}${p(utc.getUTCDate())}` +
    `T${p(utc.getUTCHours())}${p(utc.getUTCMinutes())}${p(utc.getUTCSeconds())}Z`
  );
}

export function recurrenceRrule(
  recurrence: NormalizedRecurrence,
  opts: { allDay: boolean; timeZone: string; startTime?: string },
): string {
  const freq =
    recurrence.repeat === "daily"
      ? "DAILY"
      : recurrence.repeat === "monthly"
        ? "MONTHLY"
        : recurrence.repeat === "yearly"
          ? "YEARLY"
          : "WEEKLY";
  const parts = [`FREQ=${freq}`];
  if (recurrence.interval > 1) parts.push(`INTERVAL=${recurrence.interval}`);
  if (recurrence.repeat === "weekly" || recurrence.repeat === "weekdays") {
    parts.push(`BYDAY=${recurrence.byDay.join(",")}`);
  }
  if (recurrence.count) parts.push(`COUNT=${recurrence.count}`);
  if (recurrence.until) {
    if (opts.allDay) {
      parts.push(`UNTIL=${recurrence.until.replaceAll("-", "")}`);
    } else {
      const time = opts.startTime && /^\d{2}:\d{2}:\d{2}$/.test(opts.startTime)
        ? opts.startTime
        : "00:00:00";
      parts.push(`UNTIL=${untilUtcCompact(recurrence.until, time, opts.timeZone)}`);
    }
  }
  return `RRULE:${parts.join(";")}`;
}

function joinDays(days: WeekdayCode[]): string {
  const names = days.map((code) => DAY_LABEL[code]);
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]}`;
}

function formatUntil(dateKey: string): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(new Date(Date.UTC(y, m - 1, d)));
}

export function describeRecurrence(recurrence: NormalizedRecurrence): string {
  let phrase: string;
  const n = recurrence.interval;
  if (recurrence.repeat === "weekdays") {
    phrase = n === 1 ? "every weekday" : `every ${n} weeks on weekdays`;
  } else if (recurrence.repeat === "daily") {
    phrase = n === 1 ? "every day" : `every ${n} days`;
  } else if (recurrence.repeat === "monthly") {
    phrase = n === 1 ? "every month" : `every ${n} months`;
  } else if (recurrence.repeat === "yearly") {
    phrase = n === 1 ? "every year" : `every ${n} years`;
  } else if (n === 1 && recurrence.byDay.length === 1) {
    phrase = `every ${DAY_LABEL[recurrence.byDay[0]]}`;
  } else if (n === 1) {
    phrase = `every week on ${joinDays(recurrence.byDay)}`;
  } else {
    phrase = `every ${n} weeks on ${joinDays(recurrence.byDay)}`;
  }
  if (recurrence.until) phrase += ` until ${formatUntil(recurrence.until)}`;
  else if (recurrence.count) phrase += ` for ${recurrence.count} times`;
  return phrase;
}

export function buildEventRecurrence(
  input: RecurrenceInput | null | undefined,
  opts: { start: string; allDay: boolean; timeZone: string },
): { rules: string[]; description: string } | null {
  const parts = eventStartParts(opts.start, opts.timeZone);
  const normalized = normalizeRecurrence(input, parts.dateKey);
  if (!normalized) return null;
  return {
    rules: [
      recurrenceRrule(normalized, {
        allDay: opts.allDay,
        timeZone: opts.timeZone,
        startTime: parts.time,
      }),
    ],
    description: describeRecurrence(normalized),
  };
}
