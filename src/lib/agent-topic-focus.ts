import type { GeminiMessage } from "./gemini";

/**
 * The model sees the whole Slack thread, and it used to be told that skipping
 * a write was a bug. A new subject (GTA) then kept updating notes from an
 * earlier one (K1). These rules, plus `offTopicWikiWriteError`, keep a turn
 * on the latest message.
 */
export const TOPIC_FOCUS_RULES = [
  "The latest user message is the only task. Earlier messages are background: use them only when the latest message clearly continues that subject (a short follow-up, or “that” / “it” / “save that”). When the latest message is a new subject, answer only that subject. Do not recap, continue, or write about the earlier one.",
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

/** Turns of the thread (both roles) that count as the topic of a vague follow-up. */
const RECENT_TURNS = 8;

export function offTopicWikiWriteError(
  messages: Pick<GeminiMessage, "role" | "content">[],
  tool: string,
  args: Record<string, unknown>,
): string | undefined {
  if (!WIKI_WRITE_TOOLS.has(tool)) return undefined;
  const latest = latestUserText(messages);
  if (!latest.trim()) return undefined;
  const written = writtenText(args);
  if (!written.trim()) return undefined;
  if (isFollowUp(latest) || isVague(latest)) {
    // "Update wiki" / "save that" carry no topic words: the subject is whatever
    // the thread has been about, so judge the write against recent turns.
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
