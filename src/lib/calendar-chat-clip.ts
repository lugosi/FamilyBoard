import type { ChatAttachment } from "./tabular";

/** Marker so the chat chip can label calendar clips as Event (not File). */
export const CALENDAR_EVENT_CLIP_HEADING = "# Calendar event";

const MAX_CLIP_CHARS = 60_000;

export type CalendarEventClipInput = {
  id?: string | null;
  summary?: string | null;
  description?: string | null;
  location?: string | null;
  htmlLink?: string | null;
  hangoutLink?: string | null;
  recurringEventId?: string | null;
  sourceCalendarId?: string | null;
  sourceCalendarSummary?: string | null;
  start?: { date?: string | null; dateTime?: string | null } | null;
  end?: { date?: string | null; dateTime?: string | null } | null;
  /** Human-readable when label (already formatted for the board display zone). */
  whenLabel: string;
  allDay: boolean;
  /** Wall-clock zone for start/end in the clip. Defaults to Pacific. */
  timeZone?: string;
};

/** Local copy of tabular.truncateLines — keeps this module import-free for Node tests. */
function truncateClip(text: string, max = MAX_CLIP_CHARS): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const cut = text.slice(0, max);
  const kept = cut.slice(0, Math.max(cut.lastIndexOf("\n"), 0));
  const dropped = text.slice(kept.length).split("\n").filter(Boolean).length;
  return {
    text: `${kept}\n…(truncated: ${dropped} more line(s) not shown)`,
    truncated: true,
  };
}

/**
 * Convert a Google ISO timestamp to Pacific wall-clock for agent tools
 * (`update_event` expects America/Los_Angeles with no Z/offset).
 */
export function toPacificWallClock(iso: string, timeZone = "America/Los_Angeles"): string | null {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value;
  const y = get("year");
  const m = get("month");
  const day = get("day");
  const h = get("hour");
  const min = get("minute");
  if (!y || !m || !day || !h || !min) return null;
  return `${y}-${m}-${day}T${h}:${min}`;
}

function line(label: string, value: string | null | undefined): string | null {
  const v = value?.trim();
  return v ? `${label}: ${v}` : null;
}

/** Build a chat composer attachment from a board calendar event. */
export function calendarEventToChatAttachment(ev: CalendarEventClipInput): ChatAttachment {
  const title = ev.summary?.trim() || "(no title)";
  const calendarId = ev.sourceCalendarId?.trim() || "";
  const calendarName = ev.sourceCalendarSummary?.trim() || calendarId || "calendar";
  const eventId = ev.id?.trim() || "";
  const name = eventId ? `calendar/${eventId}` : `calendar/${title}`;

  const toolLines: string[] = [];
  if (eventId) toolLines.push(`eventId: ${eventId}`);
  if (calendarId) toolLines.push(`calendarId: ${calendarId}`);
  if (ev.allDay) {
    toolLines.push("allDay: true");
    if (ev.start?.date) toolLines.push(`startDate: ${ev.start.date}`);
    if (ev.end?.date) toolLines.push(`endDate: ${ev.end.date} (Google exclusive end)`);
  } else {
    toolLines.push("allDay: false");
    const timeZone = ev.timeZone?.trim() || "America/Los_Angeles";
    const zoneLabel =
      timeZone === "America/Los_Angeles" ? "Pacific wall-clock" : `${timeZone} wall-clock`;
    const startWall = ev.start?.dateTime
      ? toPacificWallClock(ev.start.dateTime, timeZone)
      : null;
    const endWall = ev.end?.dateTime
      ? toPacificWallClock(ev.end.dateTime, timeZone)
      : null;
    if (startWall) toolLines.push(`start: ${startWall} (${zoneLabel})`);
    if (endWall) toolLines.push(`end: ${endWall} (${zoneLabel})`);
  }

  const body = [
    CALENDAR_EVENT_CLIP_HEADING,
    "",
    `Title: ${title}`,
    `When: ${ev.whenLabel}${ev.allDay ? " (all day)" : ""}`,
    `Calendar: ${calendarName}`,
    ...toolLines,
    line("Location", ev.location),
    line("Link", ev.htmlLink),
    line("Meet", ev.hangoutLink),
    line("Recurring event id", ev.recurringEventId),
    ev.description?.trim()
      ? `Description:\n${ev.description.trim()}`
      : null,
    "",
    "The family clipped this from the board calendar. Use eventId + calendarId with update_event / delete_event (Approve required). Prefer these ids over searching when they ask to reschedule, edit, or cancel this event.",
  ]
    .filter((row): row is string => row != null)
    .join("\n");

  const cut = truncateClip(body);
  const summaryBits = [title, ev.whenLabel, calendarName].filter(Boolean);
  return {
    name,
    kind: "text",
    summary: cut.truncated
      ? `${summaryBits.join(" · ")} · truncated`
      : summaryBits.join(" · "),
    text: cut.text,
    ...(cut.truncated ? { truncated: true } : {}),
  };
}

export function isCalendarEventAttachment(a: Pick<ChatAttachment, "name" | "text">): boolean {
  if (a.name.replace(/^\/+/, "").toLowerCase().startsWith("calendar/")) return true;
  return a.text.trimStart().startsWith(CALENDAR_EVENT_CLIP_HEADING);
}
