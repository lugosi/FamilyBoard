import type { GeminiMessage } from "./gemini";

/**
 * Keep the shared family todo list clean: only add or delete items when the
 * user explicitly asked for that action (or confirmed an offer).
 */
export const TODO_POLICY_RULES = [
  "Todos are explicit family tasks or named checklist lists (title, optional owner(s), optional dueDate YYYY-MM-DD). NEVER call add_todo unless the user explicitly asks to add something to the todo, task, shopping, packing, or trip list (or says yes, To-do, or Todo when you offer). Casual mentions, ideas, chores mentioned in passing, and open questions are NOT todo requests (in Slack, ongoing personal thoughts belong in `.context/<SlackUserId>/open-loops.md`, never the shared family todo list).",
  "When adding or updating a todo, resolve relative dates ('tomorrow', 'Friday', 'next Monday') into dueDate as YYYY-MM-DD against today's date, and set owner when someone is named (comma-separated for multiple household people from people/members.md — not cats or wiki folder pages; use the speaker if they say 'for me' / 'my todo'). Shopping, packing, and trip prep use kind=list with nested line items (list= or shopping=true) — never one top-level todo per item. Prefer list_todos / add_todo / update_todo / complete_todo / delete_todo over hand-editing todos/list.md.",
  "Only call delete_todo when the user explicitly asked to delete or remove a todo.",
] as const;

const PREFIX_TODO_RE = /^(?:(?:new|add)\s+)?(?:to[\s-]?dos?|tasks?)\s*[:\-–—]/i;

const LIST_NOUN_RE =
  /\b(?:to[\s-]?dos?|tasks?|check\s*list|shopping(?:\s+list)?|grocer(?:y|ies)(?:\s+list)?|pack(?:ing)?(?:\s+list)?|bring\s*list|trip\s+list|backpacking(?:\s+(?:list|prep))?|wish\s*list|black\s+friday(?:\s+list)?|gift\s+list|family\s+list|(?:the|my|our)\s+list)\b/i;

const ADD_VERB_RE =
  /\b(?:add|put|create|make|new|track|log|save|stick|throw|jot|write|include|record|append|extract|turn\b[\s\S]{0,40}\binto)\b/i;

const EXPLICIT_ADD_PHRASE_RE =
  /\b(?:(?:add|create|make|new)\s+(?:a\s+|an\s+|the\s+|this\s+|these\s+)?(?:to[\s-]?do|task|item|reminder|packing\s+list|checklist)|put\s+.+\s+on\s+(?:the|my|our|family)\s+(?:to[\s-]?do|task|shopping|grocery|packing|wish|gift|family)?\s*list|add\s+.+\s+to\s+(?:the|my|our|family)?\s*(?:to[\s-]?do|task|shopping|grocery|packing|wish|gift|family)?\s*list|remind\s+(?:me|us|everyone|the\s+family|[\p{L}][\p{L}'-]{1,24})\s+to\b)/iu;

const CONTINUATION_ADD_RE =
  /^(?:also\s+|and\s+|oh\s+and\s+|please\s+|can\s+you\s+|could\s+you\s+)*(?:add|put)\b/i;

const DELETE_VERB_RE =
  /\b(?:delete|remove|drop|clear|erase|purge|trash|wipe|get\s+rid\s+of|take\s+.+\s+off)\b/i;

const SHORT_CONFIRM_RE =
  /^(?:yes|yeah|yep|yup|sure|ok|okay|please|do it|go ahead|sounds good|add it|add that|add them|add both|add all|delete it|delete that|remove it|remove that|yes[\s,!.]*(?:please|add|put|delete|remove)\b)/i;

const MODEL_OFFERED_ADD_RE =
  /\b(?:to[\s-]?do|todos|task\s+list|shopping\s+list|want\s+me\s+to\s+add|shall\s+i\s+add|should\s+i\s+add|would\s+you\s+like\s+me\s+to\s+add|add\s+(?:it|that|them|this)\s+to\s+(?:the\s+|your\s+|our\s+)?(?:to[\s-]?do|task|shopping)?\s*list)\b/i;

const MODEL_OFFERED_DELETE_RE =
  /\b(?:delete|remove|clear)\b[\s\S]{0,60}\b(?:to[\s-]?do|todos|list|item)\b/i;

/** Typed To-do / Todo after an offer. Keep in sync with agent-reminder-choice.ts. */
const SHORT_TODO_CHOICE_RE =
  /^(?:the\s+)?to[\s-]?dos?(?:\s+list)?(?:\s+please)?[!?.]*$/i;

const REMINDER_CHOICE_OFFER_RE =
  /\b(?:to[\s-]?dos?|task\s+list|todo\s+list)\b[\s\S]{0,240}\bcalendar\b|\bcalendar\b[\s\S]{0,240}\b(?:to[\s-]?dos?|task\s+list|todo\s+list)\b/i;

function isShortTodoChoice(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 4 && SHORT_TODO_CHOICE_RE.test(text);
}

function isReminderChoiceOffer(text: string): boolean {
  return (
    REMINDER_CHOICE_OFFER_RE.test(text) &&
    /\bor\b/i.test(text) &&
    /\b(?:want|shall|should|would|can|could|put|add|offer|remind|pick|choose|which)\b/i.test(
      text,
    )
  );
}

const ADD_TODO_BLOCKED_ERROR =
  "Blocked: only call add_todo when the user explicitly asks to add something to the todo, task, or shopping list (or confirms your offer). Do not add todos proactively from casual conversation, questions, or open thoughts. Answer normally without adding a todo, or ask if they would like it added.";

const DELETE_TODO_BLOCKED_ERROR =
  "Blocked: only call delete_todo when the user explicitly asks to delete or remove a todo (or confirms your offer).";

/** Slack threads prefix each turn with "Name: ", unless the line starts with "Todo: …". */
function stripSpeakerPrefix(content: string): string {
  const trimmed = (content ?? "").trim();
  if (PREFIX_TODO_RE.test(trimmed)) return trimmed;
  return trimmed
    .replace(/^(?:[\p{L}][\p{L}.'-]{0,40})(?:\s+[\p{L}][\p{L}.'-]{0,40}){0,2}:\s+/u, "")
    .trim();
}

function lastMessages(
  messages: Pick<GeminiMessage, "role" | "content">[],
): { latestUser: string; prevModel: string; prevUser: string } {
  let latestIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === "user" && messages[i].content?.trim()) {
      latestIdx = i;
      break;
    }
  }
  if (latestIdx < 0) return { latestUser: "", prevModel: "", prevUser: "" };

  let prevModel = "";
  for (let i = latestIdx - 1; i >= 0; i--) {
    if (messages[i]?.role === "model" && messages[i].content?.trim()) {
      prevModel = messages[i].content.trim();
      break;
    }
  }
  let prevUser = "";
  for (let i = latestIdx - 1; i >= 0; i--) {
    if (messages[i]?.role === "user" && messages[i].content?.trim()) {
      prevUser = stripSpeakerPrefix(messages[i].content);
      break;
    }
  }
  return {
    latestUser: stripSpeakerPrefix(messages[latestIdx].content),
    prevModel,
    prevUser,
  };
}

function isShortConfirmation(text: string): boolean {
  const words = text.split(/\s+/).filter(Boolean);
  return words.length > 0 && words.length <= 14 && SHORT_CONFIRM_RE.test(text);
}

/**
 * True when the latest user message explicitly asks to add a todo/shopping item,
 * or confirms an offer to add one.
 */
export function isTodoAddRequested(
  messages: Pick<GeminiMessage, "role" | "content">[],
): boolean {
  const { latestUser, prevModel, prevUser } = lastMessages(messages);
  if (!latestUser) return false;

  // A calendar pick after a reminder offer is not a todo add, even if the
  // offer mentioned the todo list.
  if (
    /\bcalendar\b/i.test(latestUser) &&
    !/\b(?:to[\s-]?dos?|task\s+list|shopping(?:\s+list)?)\b/i.test(latestUser)
  ) {
    return false;
  }

  if (PREFIX_TODO_RE.test(latestUser)) return true;
  if (EXPLICIT_ADD_PHRASE_RE.test(latestUser)) return true;
  if (LIST_NOUN_RE.test(latestUser) && ADD_VERB_RE.test(latestUser)) return true;

  // Short follow-up like "yes, add it" after the assistant offered to add a todo.
  if (isShortConfirmation(latestUser) && MODEL_OFFERED_ADD_RE.test(prevModel)) {
    return true;
  }

  // After a todo offer, or a todo-or-calendar reminder choice, "To-do" / "Todo"
  // is the ask. Do not require a second "yes".
  if (
    isShortTodoChoice(latestUser) &&
    (MODEL_OFFERED_ADD_RE.test(prevModel) || isReminderChoiceOffer(prevModel))
  ) {
    return true;
  }

  // Continuation right inside an active todo-list exchange: e.g. "add milk too"
  if (
    CONTINUATION_ADD_RE.test(latestUser) &&
    (LIST_NOUN_RE.test(prevUser) || LIST_NOUN_RE.test(prevModel))
  ) {
    return true;
  }

  return false;
}

export function isTodoDeleteRequested(
  messages: Pick<GeminiMessage, "role" | "content">[],
): boolean {
  const { latestUser, prevModel } = lastMessages(messages);
  if (!latestUser) return false;
  if (DELETE_VERB_RE.test(latestUser)) return true;
  if (isShortConfirmation(latestUser) && MODEL_OFFERED_DELETE_RE.test(prevModel)) {
    return true;
  }
  return false;
}

/**
 * Server-side guardrail so casual chat never adds or deletes family todos.
 */
export function unrequestedTodoMutationError(
  messages: Pick<GeminiMessage, "role" | "content">[],
  tool: string,
): string | undefined {
  if (tool === "add_todo") {
    return isTodoAddRequested(messages) ? undefined : ADD_TODO_BLOCKED_ERROR;
  }
  if (tool === "delete_todo") {
    return isTodoDeleteRequested(messages) ? undefined : DELETE_TODO_BLOCKED_ERROR;
  }
  return undefined;
}
