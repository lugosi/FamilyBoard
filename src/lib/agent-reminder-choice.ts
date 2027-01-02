/**
 * Board chat reminder choice: when the assistant offers the todo list or the
 * calendar, attach tappable chips. Pure helpers — no I/O.
 */

export type ReminderChoiceAction = {
  id: string;
  label: string;
  prompt: string;
};

/** Chip send text. The todo guard already treats this as an explicit add. */
export const REMINDER_TODO_PROMPT = "Add it to the todo list";
/** Must not start with add/put: after a todo offer those verbs count as a todo continuation. */
export const REMINDER_CALENDAR_PROMPT = "Calendar";

const TODO_NOUN_RE = /\b(?:to[\s-]?dos?|task\s+list|todo\s+list)\b/i;
const CALENDAR_NOUN_RE = /\bcalendar\b/i;
const CHOICE_OR_RE = /\bor\b/i;
const OFFER_VERB_RE =
  /\b(?:want|shall|should|would|can|could|put|add|offer|remind|pick|choose|which)\b/i;

/** Short typed answers after a reminder-choice offer. */
const SHORT_TODO_CHOICE_RE =
  /^(?:the\s+)?to[\s-]?dos?(?:\s+list)?(?:\s+please)?[!?.]*$/i;
const SHORT_CALENDAR_CHOICE_RE = /^(?:the\s+)?calendar(?:\s+please)?[!?.]*$/i;

function shortReply(text: string): string {
  return (text ?? "").trim();
}

function wordCount(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/**
 * True when the assistant asked the family to pick a todo or a calendar
 * reminder. A recap that merely mentions both lists is not a choice.
 */
export function isReminderChoiceOffer(text: string): boolean {
  const t = shortReply(text);
  if (!t) return false;
  if (!TODO_NOUN_RE.test(t) || !CALENDAR_NOUN_RE.test(t)) return false;
  return CHOICE_OR_RE.test(t) && OFFER_VERB_RE.test(t);
}

/** Typed To-do / Todo / to-do / the todo list after an offer. */
export function isShortTodoChoice(text: string): boolean {
  const t = shortReply(text);
  if (!t || wordCount(t) > 4) return false;
  return SHORT_TODO_CHOICE_RE.test(t);
}

export function isShortCalendarChoice(text: string): boolean {
  const t = shortReply(text);
  if (!t || wordCount(t) > 3) return false;
  return SHORT_CALENDAR_CHOICE_RE.test(t);
}

export function reminderChoiceQuickActions(): ReminderChoiceAction[] {
  return [
    { id: "reminder-todo", label: "To-do", prompt: REMINDER_TODO_PROMPT },
    { id: "reminder-calendar", label: "Calendar", prompt: REMINDER_CALENDAR_PROMPT },
  ];
}

/** Keep tool chips when present; otherwise attach the reminder choice. */
export function withReminderChoiceChips(
  reply: string,
  existing?: ReminderChoiceAction[],
): ReminderChoiceAction[] | undefined {
  if (existing?.length) return existing;
  if (!isReminderChoiceOffer(reply)) return existing;
  return reminderChoiceQuickActions();
}

export const REMINDER_CHOICE_RULES = [
  "If someone wants a reminder but has not chosen the todo list or the calendar, ask once which they want. Keep the title and day in that question. The board then shows tappable To-do and Calendar chips.",
  "When they tap To-do, send To-do / Todo, or say add it to the todo list after that offer, call add_todo in that same turn with the title and due date already discussed. Do not ask them to say yes.",
  "When they tap Calendar, reply Calendar, or say add it to the calendar after that offer, call create_event. Do not call add_todo for a calendar choice. That write waits for Approve / Deny. Do not ask them to type approve.",
  "A passing mention, a question, or an open thought is still not a todo request.",
] as const;
