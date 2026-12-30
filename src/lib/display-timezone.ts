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

function zoneOffsetName(timeZone: string, now: Date): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    timeZoneName: "shortOffset",
    hour: "numeric",
  }).formatToParts(now);
  return parts.find((p) => p.type === "timeZoneName")?.value ?? "";
}

/**
 * True when `timeZone` follows Pacific offset now and in ~6 months.
 * Same-offset-now alone would treat Arizona as Pacific in summer.
 */
export function isFamilyDisplayZone(
  timeZone: string,
  now = new Date(),
): boolean {
  if (timeZone === FAMILY_TIME_ZONE) return true;
  try {
    const later = new Date(now.getTime() + 182 * 24 * 60 * 60 * 1000);
    return (
      zoneOffsetName(timeZone, now) === zoneOffsetName(FAMILY_TIME_ZONE, now) &&
      zoneOffsetName(timeZone, later) === zoneOffsetName(FAMILY_TIME_ZONE, later)
    );
  } catch {
    return false;
  }
}

/** True when the browser is already on Pacific (LA / Vancouver / …). */
export function isBrowserInFamilyTimeZone(now = new Date()): boolean {
  return isFamilyDisplayZone(browserTimeZone(), now);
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

/** Add calendar days to a YYYY-MM-DD key without using the device zone. */
export function addDateKeyDays(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Monday = 0 … Sunday = 6 for a YYYY-MM-DD key. */
export function mondayIndexForDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  const utcDay = new Date(Date.UTC(y, m - 1, d, 12)).getUTCDay();
  return utcDay === 0 ? 6 : utcDay - 1;
}

export function startOfWeekMondayDateKey(dateKey: string): string {
  return addDateKeyDays(dateKey, -mondayIndexForDateKey(dateKey));
}

export function dateKeysInclusive(
  fromKey: string,
  toInclusiveKey: string,
): string[] {
  const out: string[] = [];
  let cur = fromKey;
  let guard = 0;
  while (cur <= toInclusiveKey && guard++ < 400) {
    out.push(cur);
    cur = addDateKeyDays(cur, 1);
  }
  return out;
}

/** Inclusive day span between two YYYY-MM-DD keys. */
export function dateKeySpanDays(fromKey: string, toInclusiveKey: string): number {
  const [fy, fm, fd] = fromKey.split("-").map(Number);
  const [ty, tm, td] = toInclusiveKey.split("-").map(Number);
  const from = Date.UTC(fy, fm - 1, fd);
  const to = Date.UTC(ty, tm - 1, td);
  return Math.round((to - from) / 86_400_000);
}

/** datetime-local value for an instant in `timeZone`. */
export function datetimeLocalInZone(isoOrDate: string | Date, timeZone: string): string {
  const d = typeof isoOrDate === "string" ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

/** Open-Meteo local timestamps have no offset; interpret them in the forecast zone. */
export function instantFromNaiveLocal(
  iso: string,
  timeZone: string,
): Date | null {
  const trimmed = iso.trim();
  if (!trimmed) return null;
  if (/[zZ]|[+-]\d{2}:\d{2}$/.test(trimmed)) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  const m = trimmed.match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/,
  );
  if (!m) {
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return zonedDateTime(
    m[1]!,
    timeZone,
    Number(m[2]),
    Number(m[3]),
    Number(m[4] ?? 0),
  );
}

/** Parse a datetime-local wall clock in `timeZone` to an ISO instant. */
export function isoFromDatetimeLocalInZone(
  value: string,
  timeZone: string,
): string | null {
  const m = value.trim().match(
    /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/,
  );
  if (!m) return null;
  return zonedDateTime(
    m[1]!,
    timeZone,
    Number(m[2]),
    Number(m[3]),
    Number(m[4] ?? 0),
  ).toISOString();
}

/**
 * Keep the same instant when the form switches My time ↔ Pacific.
 * All-day YYYY-MM-DD keys are left unchanged.
 */
export function remapDatetimeLocalZone(
  value: string,
  fromZone: string,
  toZone: string,
): string {
  if (fromZone === toZone) return value;
  const iso = isoFromDatetimeLocalInZone(value, fromZone);
  if (!iso) return value;
  return datetimeLocalInZone(iso, toZone);
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}

/**
 * Board chat display zone. Invalid or Pacific-equivalent zones stay on the
 * family calendar zone. Slack never calls this.
 */
export function resolveBoardChatTimeZone(
  requested: unknown,
  familyTimeZone = FAMILY_TIME_ZONE,
): string {
  if (typeof requested !== "string") return familyTimeZone;
  const tz = requested.trim();
  if (!tz || !isValidIanaTimeZone(tz)) return familyTimeZone;
  if (isFamilyDisplayZone(tz)) return familyTimeZone;
  return tz;
}

export function datetimeLocalForDateKey(
  dateKey: string,
  hour: number,
  minute: number,
): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dateKey}T${pad(hour)}:${pad(minute)}`;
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
  window.dispatchEvent(new Event(DISPLAY_TZ_CHANGE_EVENT));
}

export const DISPLAY_TZ_CHANGE_EVENT = "familyboard-display-tz";
export const BROWSER_TZ_CHANGE_EVENT = "familyboard-browser-tz";

const displayTzListeners = new Set<() => void>();

function emitDisplayTzChange() {
  displayTzListeners.forEach((listener) => listener());
}

export function subscribeDisplayTimeZone(onStoreChange: () => void): () => void {
  displayTzListeners.add(onStoreChange);
  if (typeof window === "undefined") {
    return () => {
      displayTzListeners.delete(onStoreChange);
    };
  }
  const onStorage = (event: StorageEvent) => {
    if (event.key === DISPLAY_TZ_STORAGE_KEY || event.key === null) {
      onStoreChange();
    }
  };
  const onVisible = () => {
    if (document.visibilityState === "visible") {
      window.dispatchEvent(new Event(BROWSER_TZ_CHANGE_EVENT));
      onStoreChange();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(DISPLAY_TZ_CHANGE_EVENT, onStoreChange);
  window.addEventListener(BROWSER_TZ_CHANGE_EVENT, onStoreChange);
  document.addEventListener("visibilitychange", onVisible);
  return () => {
    displayTzListeners.delete(onStoreChange);
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(DISPLAY_TZ_CHANGE_EVENT, onStoreChange);
    window.removeEventListener(BROWSER_TZ_CHANGE_EVENT, onStoreChange);
    document.removeEventListener("visibilitychange", onVisible);
  };
}

export function getPreferFamilyTimeZoneSnapshot(): boolean {
  return readPreferFamilyTimeZone();
}

export function getPreferFamilyTimeZoneServerSnapshot(): boolean {
  return false;
}

export function getBrowserTimeZoneSnapshot(): string {
  return browserTimeZone();
}

export function getBrowserTimeZoneServerSnapshot(): string {
  return FAMILY_TIME_ZONE;
}

export function setPreferFamilyTimeZone(value: boolean): void {
  writePreferFamilyTimeZone(value);
  emitDisplayTzChange();
}
