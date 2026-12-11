/** Client-safe display timezone helpers (board clock / calendar labels). */

/** Family home zone — calendar writes and Slack agent stay on this. */
export const FAMILY_TIME_ZONE = "America/Los_Angeles";

export const DISPLAY_TZ_STORAGE_KEY = "familyboard.preferFamilyTimeZone";

export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || FAMILY_TIME_ZONE;
  } catch {
    return FAMILY_TIME_ZONE;
  }
}

/** True when the browser is already on Pacific (LA / Vancouver / …). */
export function isBrowserInFamilyTimeZone(now = new Date()): boolean {
  const browser = browserTimeZone();
  if (browser === FAMILY_TIME_ZONE) return true;
  // Same offset as LA at this instant → treat as Pacific for the toggle.
  try {
    const fmt = (tz: string) =>
      new Intl.DateTimeFormat("en-US", {
        timeZone: tz,
        timeZoneName: "shortOffset",
        hour: "numeric",
      }).formatToParts(now);
    const offset = (parts: Intl.DateTimeFormatPart[]) =>
      parts.find((p) => p.type === "timeZoneName")?.value ?? "";
    return offset(fmt(browser)) === offset(fmt(FAMILY_TIME_ZONE));
  } catch {
    return false;
  }
}

/**
 * Display zone for the board.
 * - preferFamily → always Pacific
 * - else browser zone (so travelers see local wall-clock by default)
 */
export function resolveDisplayTimeZone(preferFamily: boolean): string {
  if (preferFamily) return FAMILY_TIME_ZONE;
  return browserTimeZone();
}

export function dateKeyInTimeZone(d: Date, timeZone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

export function formatTimeInZone(
  d: Date,
  timeZone: string,
  opts?: Intl.DateTimeFormatOptions,
): string {
  return d.toLocaleTimeString(undefined, {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    ...opts,
  });
}

export function formatDateInZone(
  d: Date,
  timeZone: string,
  opts?: Intl.DateTimeFormatOptions,
): string {
  return d.toLocaleDateString(undefined, {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
    ...opts,
  });
}

/** Short zone label for the clock, e.g. "PST" / "PDT" / "CET". */
export function shortTimeZoneName(d: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      timeZoneName: "short",
      hour: "numeric",
    }).formatToParts(d);
    return parts.find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  } catch {
    return timeZone;
  }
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

/** Wall-clock YYYY-MM-DD HH:mm:ss in `timeZone` as a Date instant. */
export function zonedDateTime(
  dateKey: string,
  timeZone: string,
  hour = 0,
  minute = 0,
  second = 0,
): Date {
  const [y, m, d] = dateKey.split("-").map(Number);
  const guess = Date.UTC(y, m - 1, d, hour, minute, second);
  const offset1 = zoneOffsetMsAt(new Date(guess), timeZone);
  const instant = guess - offset1;
  const offset2 = zoneOffsetMsAt(new Date(instant), timeZone);
  return new Date(guess - offset2);
}

/** Midnight of YYYY-MM-DD in `timeZone` as a Date instant. */
export function zonedMidnight(dateKey: string, timeZone: string): Date {
  return zonedDateTime(dateKey, timeZone, 0, 0, 0);
}

export function readPreferFamilyTimeZone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(DISPLAY_TZ_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function writePreferFamilyTimeZone(value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(DISPLAY_TZ_STORAGE_KEY, "1");
    else window.localStorage.removeItem(DISPLAY_TZ_STORAGE_KEY);
  } catch {
    /* ignore quota / private mode */
  }
}
