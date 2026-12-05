import type { GeminiMessage } from "./gemini";

/**
 * The model sees the whole Slack thread, and it used to be told that skipping
 * a write was a bug. A new subject (GTA) then kept updating notes from an
 * earlier one (K1). These rules, plus `offTopicWikiWriteError`, keep a turn
 * on the latest message.
 *
 * Pure acknowledgments (“Cool”, “Thanks”) are a separate trap: with no topic
 * words, the model used to revive an older open-loop / calendar item (brunch
 * after a Kinstretch answer). `acknowledgmentToolError` blocks tools on those
 * turns; the prompt tells the model to stay with the last subject briefly.
 *
 * Self-knowledge asks (“what do you know about me”) are another: the model
 * treated open-loops / calendar leftovers as “things I know about you” and
 * tacked on brunch / screenshot hedges. `isSelfKnowledgeAsk` + index filtering
 * keep those turns on durable personal facts only.
 */
export const TOPIC_FOCUS_RULES = [
  "The latest user message is the only task. Earlier messages are background: use them only when the latest message clearly continues that subject (a short follow-up, or “that” / “it” / “save that”). When the latest message is a new subject, answer only that subject. Do not recap, continue, or write about the earlier one.",
  "When the latest message is only an acknowledgment (Cool, Thanks, Nice, Got it, 👍, and similar — not Yes / OK / Sure confirming an offer you just made), reply briefly about the last subject only. Do not call tools. Do not bring back an earlier open loop, calendar item, shopping thread, or personal-context note.",
  "When they ask what you know / remember about them (their profile, prefs, or personal context summary), answer with durable personal facts only. Do not mention open loops, pending tasks, upcoming calendar items, or hedge about older screenshots or attachments unless they asked about those. Open loops and plans belong only when they ask about tasks, plans, or what’s coming up.",
  "Wiki writes — family wiki and `.context/` — must record the latest message, or, when it is a vague follow-up (“update wiki”, “save that”), what the recent conversation was about. A longer note that stays on that subject is allowed. The server rejects a write that is about a different topic. If a write is blocked or fails, never say it was saved: retry with a correct write or state plainly what was not saved.",
] as const;

const WIKI_WRITE_TOOLS = new Set(["create_wiki_page", "edit_wiki_section", "rewrite_wiki_page"]);

const STOP = new Set([
  "about","active","after","again","also","and","another","are","around","back","because","been","before","being","best","could","doing","does","down","each","facts","from","have","having","here","into","just","like","more","need","notes","only","onto","over","page","place","please","really","right","save","saved","section","should","some","something","still","than","that","them","then","there","these","they","this","those","very","want","what","when","where","which","wiki","with","would","your",
]);

/** Context fact lines end in created/updated/weight metadata that is not the topic. */
const FACT_META =
  /\s*·\s*created:\s*\d{4}-\d{2}-\d{2}\s*·\s*updated:\s*\d{4}-\d{2}-\d{2}\s*·\s*weight:\s*\d+/gi;

const FOLLOW_UP =
  /^(yes|yeah|yep|yup|ok|okay|sure|please|do it|go ahead|sounds good)\b/i;

const FOLLOW_UP_REF =
  /\b(save|remember|note|log|add|put|update|write)\b[\s\S]{0,40}\b(that|this|it|them|those|same)\b/i;

/**
 * Soft closers — not confirmations. “Cool” after a factual answer must not be
 * treated like “yes, add that brunch” or as a cue to work an older open loop.
 */
const PURE_ACK_PHRASE =
  /^(?:(?:oh|ah|well|ok\s+then|alright)\s+)?(?:cool|thanks|thank\s*you|thx|ty|nice|great|awesome|perfect|got\s*it|good\s*to\s*know|noted|copy|cheers|lovely|sweet|neat|amazing|wonderful|fantastic|excellent|rad|solid|appreciate\s*it|thank\s*you\s*so\s*much)(?:\s+(?:cool|thanks|thank\s*you|thx|ty|nice|great|awesome|perfect))*$/i;

/** Turns of the thread (both roles) that count as the topic of a vague follow-up. */
const RECENT_TURNS = 8;

const ACK_TOOL_ERROR =
  "Blocked: the latest message is only an acknowledgment (like “Cool” or “Thanks”). Reply briefly about the last subject — do not call tools, and do not revive an earlier open loop or calendar item.";

const SELF_KNOWLEDGE_CALENDAR_ERROR =
  "Blocked: this is a self-knowledge / profile question. Summarize durable personal facts only — do not look up the calendar or revive open loops / brunch-style leftovers.";

const SELF_KNOWLEDGE_OPEN_LOOPS_ERROR =
  "Blocked: this is a self-knowledge / profile question. Do not read or edit open-loops; answer from profile / prefs / durable topic pages only.";

/** Calendar tools that pull upcoming events into a “about me” answer. */
const SELF_KNOWLEDGE_BLOCKED_CALENDAR = new Set([
  "find_events",
  "create_event",
  "update_event",
  "delete_event",
  "list_calendars",
]);

/**
 * “What do you know about me” / profile summary — not “what’s on my plate”
 * or a topic-specific question that happens to say “about me”.
 */
const SELF_KNOWLEDGE_ASK =
  /\b(?:what\s+do\s+you\s+(?:know|remember|have)\s+about\s+me\b|what\s+have\s+you\s+(?:learned|got|gotten|stored|saved|written)\s+(?:down\s+)?about\s+me\b|tell\s+me\s+what\s+you\s+(?:know|remember)\s+about\s+(?:me|myself)\b|what\s+do\s+you\s+remember\s+about\s+me\b|do\s+you\s+know\s+anything\s+about\s+me\b|who\s+am\s+i\s+to\s+you\b|what(?:'s|\s+is)\s+my\s+(?:profile|personal\s+context)\b|summarize\s+(?:my\s+)?(?:personal\s+)?(?:context|profile|prefs|preferences)\b|what\s+have\s+you\s+got\s+on\s+me\b)/i;

/**
 * True when the latest user message is only a soft acknowledgment (Cool /
 * Thanks / …), not a Yes/OK confirmation of an offer.
 */
export function isPureAcknowledgment(
  messages: Pick<GeminiMessage, "role" | "content">[],
): boolean {
  const latest = latestUserText(messages);
  if (!latest.trim()) return false;
  return isAcknowledgmentText(latest);
}

/**
 * True when they asked for a personal-facts / profile summary, not tasks or
 * upcoming plans.
 */
export function isSelfKnowledgeAsk(
  messages: Pick<GeminiMessage, "role" | "content">[],
): boolean {
  const latest = latestUserText(messages);
  if (!latest.trim()) return false;
  return isSelfKnowledgeText(latest);
}

/**
 * Block every tool on a pure-acknowledgment turn so brunch/open-loops cannot
 * win over the last subject (e.g. Kinstretch) after “Cool”.
 */
export function acknowledgmentToolError(
  messages: Pick<GeminiMessage, "role" | "content">[],
  _tool: string,
): string | undefined {
  if (!isPureAcknowledgment(messages)) return undefined;
  return ACK_TOOL_ERROR;
}

/**
 * On “what do you know about me”, block calendar lookups and open-loops
 * reads/writes so pending brunch / screenshot leftovers cannot pad the answer.
 */
export function selfKnowledgeToolError(
  messages: Pick<GeminiMessage, "role" | "content">[],
  tool: string,
  args: Record<string, unknown> = {},
): string | undefined {
  if (!isSelfKnowledgeAsk(messages)) return undefined;
  if (SELF_KNOWLEDGE_BLOCKED_CALENDAR.has(tool)) return SELF_KNOWLEDGE_CALENDAR_ERROR;
  if (
    (tool === "read_wiki_page" ||
      tool === "edit_wiki_section" ||
      tool === "rewrite_wiki_page" ||
      tool === "search_wiki") &&
    targetsOpenLoops(args)
  ) {
    return SELF_KNOWLEDGE_OPEN_LOOPS_ERROR;
  }
  return undefined;
}

export function offTopicWikiWriteError(
  messages: Pick<GeminiMessage, "role" | "content">[],
  tool: string,
  args: Record<string, unknown>,
): string | undefined {
  if (!WIKI_WRITE_TOOLS.has(tool)) return undefined;
  const latest = latestUserText(messages);
  if (!latest.trim()) return undefined;
  // Acknowledgments are handled by acknowledgmentToolError (no writes at all).
  if (isAcknowledgmentText(latest)) return ACK_TOOL_ERROR;
  const written = writtenText(args);
  if (!written.trim()) return undefined;
  if (isFollowUp(latest) || isVague(latest) || isShortContinuation(latest)) {
    // "Update wiki" / "save that" / short answers like "Both" carry little or no
    // topic words: the subject is whatever the thread has been about, so judge
    // the write against recent turns (not only the latest bare reply).
    const recent = recentThreadText(messages);
    if (!tokens(recent).length) return undefined;
    if (sharesRecentTopic(recent, written)) return undefined;
    return OFF_TOPIC_ERROR;
  }
  if (sharesTopic(latest, written, priorUserTexts(messages))) return undefined;
  return OFF_TOPIC_ERROR;
}

const OFF_TOPIC_ERROR =
  "Blocked: this wiki write is about a different topic than the latest user message and the recent conversation. If the user asked you to save what the thread has been about, retry with a write that records that subject. Otherwise answer the latest message only and do not update notes from an earlier topic. If you did not save something, say so plainly.";

function latestUserText(messages: Pick<GeminiMessage, "role" | "content">[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role === "user" && message.content.trim()) return message.content;
  }
  return "";
}

/** Last few turns plus the most recent substantive user message (the pending topic). */
function recentThreadText(messages: Pick<GeminiMessage, "role" | "content">[]): string {
  const window = messages.slice(-RECENT_TURNS);
  const parts = window.map((m) => m.content);
  const hasSubstantive = window.some((m) => m.role === "user" && !isVague(m.content) && !isFollowUp(m.content));
  if (!hasSubstantive) {
    for (let i = messages.length - RECENT_TURNS - 1; i >= 0; i--) {
      const m = messages[i];
      if (m?.role === "user" && !isVague(m.content) && !isFollowUp(m.content)) {
        parts.push(m.content);
        break;
      }
    }
  }
  return parts.join("\n");
}

/** Slack threads prefix each turn with "Name: ". That name is not the topic. */
function messageBody(content: string): string {
  return content.replace(
    /^(?:[\p{L}][\p{L}.'-]{0,40})(?:\s+[\p{L}][\p{L}.'-]{0,40}){0,2}:\s+/u,
    "",
  );
}

function isFollowUp(latest: string): boolean {
  const body = messageBody(latest).trim();
  const words = body.split(/\s+/).filter(Boolean);
  if (words.length > 14) return false;
  return FOLLOW_UP.test(body) || FOLLOW_UP_REF.test(body);
}

function isAcknowledgmentText(latest: string): boolean {
  const body = messageBody(latest).trim();
  if (!body) return false;
  // Emoji / punctuation-only soft closer.
  const withoutEmoji = body
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, " ")
    .replace(/[.!,?…:;~*"'`]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!withoutEmoji) return true;
  const words = withoutEmoji.split(/\s+/).filter(Boolean);
  if (words.length > 6 || withoutEmoji.length > 48) return false;
  // Confirmations of offers stay on the follow-up path, not this one.
  if (FOLLOW_UP.test(withoutEmoji) || FOLLOW_UP_REF.test(withoutEmoji)) return false;
  return PURE_ACK_PHRASE.test(withoutEmoji);
}

function isSelfKnowledgeText(latest: string): boolean {
  const body = messageBody(latest).trim();
  if (!body) return false;
  return SELF_KNOWLEDGE_ASK.test(body);
}

function targetsOpenLoops(args: Record<string, unknown>): boolean {
  for (const key of ["path", "newPath", "query", "q", "text"] as const) {
    const value = args[key];
    if (typeof value === "string" && /open-loops\.md\b|\/open-loops\b/i.test(value)) {
      return true;
    }
  }
  if (typeof args.category === "string" && /open-loops/i.test(args.category)) {
    return true;
  }
  return false;
}

/** Words that name the save action or the destination, not the subject. */
const COMMAND_WORDS = new Set([
  "update","updated","wiki","profile","context","remember","record","store","everything","sync","write","notes","note","save","saved","add","log","that","this","them","those","same","please","thanks","thank","now","pages","page","memory","folder",
]);

function isVague(latest: string): boolean {
  const body = messageBody(latest).trim();
  const words = body.split(/\s+/).filter(Boolean);
  if (words.length > 14) return false;
  return !tokens(latest).some((token) => !COMMAND_WORDS.has(token));
}

/**
 * Short answers that continue the prior turn (“Both”, “Ropes”, “Boulder”) —
 * not a new multi-word subject. Without this, topic-focus only saw the bare
 * reply and blocked open-loop / wiki writes about the unchanged thread topic.
 */
function isShortContinuation(latest: string): boolean {
  const body = messageBody(latest).trim();
  if (!body) return false;
  if (isAcknowledgmentText(latest) || isFollowUp(latest) || isVague(latest)) {
    return false;
  }
  const words = body.split(/\s+/).filter(Boolean);
  if (words.length > 4) return false;
  return tokens(latest).length <= 2;
}

function sharesRecentTopic(recent: string, written: string): boolean {
  const known = tokens(recent);
  const content = tokens(written.replace(FACT_META, ""));
  return content.some((token) => known.some((candidate) => sameToken(token, candidate)));
}

function writtenText(args: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ["text", "body", "title", "summary", "section"]) {
    const value = args[key];
    if (typeof value === "string") parts.push(value);
  }
  if (Array.isArray(args.tags)) {
    parts.push(args.tags.filter((tag): tag is string => typeof tag === "string").join(" "));
  }
  return parts.join("\n");
}

function tokens(text: string): string[] {
  const found = messageBody(text).toLowerCase().match(/[a-z0-9][a-z0-9.+#-]{1,}/g) ?? [];
  const out: string[] = [];
  for (const token of found) {
    if (STOP.has(token)) continue;
    if (/^(19|20)\d{2}$/.test(token)) continue;
    if (/\d/.test(token) ? token.length < 2 : token.length < 4) continue;
    out.push(token);
  }
  return out;
}

function sameToken(contentToken: string, userToken: string): boolean {
  if (contentToken === userToken) return true;
  const contentNum = contentToken.replace(/[^0-9.]/g, "");
  const userNum = userToken.replace(/[^0-9.]/g, "");
  if (contentNum.length >= 3 && contentNum === userNum) return true;
  if (contentToken.length >= 4 && userToken.length >= 4) {
    return contentToken.startsWith(userToken) || userToken.startsWith(contentToken);
  }
  return false;
}

function priorUserTexts(messages: Pick<GeminiMessage, "role" | "content">[]): string[] {
  const users: string[] = [];
  for (const message of messages) {
    if (message.role === "user" && message.content.trim()) users.push(message.content);
  }
  return users.slice(0, -1);
}

function contentTokens(written: string): string[] {
  return tokens(written.replace(FACT_META, ""));
}

function hitCount(source: string, content: string[]): number {
  const known = tokens(source);
  let hits = 0;
  for (const token of content) {
    if (known.some((candidate) => sameToken(token, candidate))) hits += 1;
  }
  return hits;
}

/**
 * Allow a note that mentions the latest subject, including a longer paraphrase.
 * Reject it when it never mentions that subject, or when it matches an older
 * user message more strongly (the kart note during a new question).
 */
function sharesTopic(latest: string, written: string, earlier: string[]): boolean {
  const content = contentTokens(written);
  if (!content.length) return false;
  const latestHits = hitCount(latest, content);
  if (latestHits < 1) return false;
  let earlierHits = 0;
  for (const text of earlier) {
    earlierHits = Math.max(earlierHits, hitCount(text, content));
  }
  return latestHits >= earlierHits;
}

/**
 * Plain-language note for wiki writes that were blocked or failed and never
 * succeeded on a later retry of the same tool, so the reply cannot imply they
 * were saved.
 */
export function unsavedWikiWriteNotice(
  actions: { tool: string; ok: boolean; label: string; target?: string }[],
): string {
  const unsaved: string[] = [];
  actions.forEach((action, i) => {
    if (action.ok || !WIKI_WRITE_TOOLS.has(action.tool)) return;
    const retried = actions
      .slice(i + 1)
      .some((later) => later.ok && later.tool === action.tool);
    if (retried) return;
    const what = action.target ? ` (${action.target})` : "";
    const entry = `${action.tool.replace(/_/g, " ")}${what}`;
    if (!unsaved.includes(entry)) unsaved.push(entry);
  });
  if (!unsaved.length) return "";
  return `\n\nNot saved: ${unsaved.join("; ")} did not go through, so those notes were not written. Tell me what to record and I'll try again.`;
}

export function writeTarget(args: Record<string, unknown>): string | undefined {
  for (const key of ["path", "title"]) {
    const value = args[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}
