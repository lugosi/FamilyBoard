/**
 * Pure helpers for Cool/Thanks → personal “worked well” gists (zero imports).
 * Server writes these under `.context/<U>/praised-answers.md` without tools.
 */

export const WORKED_WELL_PREFIX = "Worked well:";
export const PRAISED_ANSWERS_PAGE = "praised-answers.md";
/** Cap fact text so the personal index stays small. */
export const WORKED_WELL_MAX_CHARS = 160;

const SPEAKER_PREFIX =
  /^(?:[\p{L}][\p{L}.'-]{0,40})(?:\s+[\p{L}][\p{L}.'-]{0,40}){0,2}:\s+/u;

const SCRUBBED_REPLY =
  /^\(Reply not saved: it may have included text from a photo\.\)$/i;

type RoleContent = { role: string; content: string };

/** Strip Slack "Name: " labels from thread turns. */
export function stripSpeakerPrefix(content: string): string {
  return content.replace(SPEAKER_PREFIX, "").trim();
}

export function isScrubbedModelReply(content: string): boolean {
  return SCRUBBED_REPLY.test(stripSpeakerPrefix(content).trim());
}

function collapseWs(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/** First line / sentence-ish clip for gist bits. */
export function clipGistBit(text: string, max: number): string {
  let s = collapseWs(text);
  // Drop leading markdown noise.
  s = s.replace(/^[*_`>#\-\s]+/, "");
  if (s.length <= max) return s;
  const cut = s.slice(0, max - 1);
  const at = Math.max(cut.lastIndexOf(" "), cut.lastIndexOf(","), cut.lastIndexOf(";"));
  const base = at > max * 0.45 ? cut.slice(0, at) : cut;
  return `${base.replace(/[,:;.\-–—]+$/, "")}…`;
}

/**
 * Compact “Worked well: <ask> → <reply>” line (no fact metadata).
 */
export function buildWorkedWellGist(ask: string, reply: string): string {
  const askBit = clipGistBit(stripSpeakerPrefix(ask), 72);
  const replyBit = clipGistBit(stripSpeakerPrefix(reply), 72);
  let text = `${WORKED_WELL_PREFIX} ${askBit} → ${replyBit}`;
  text = collapseWs(text);
  if (text.length > WORKED_WELL_MAX_CHARS) {
    text = `${text.slice(0, WORKED_WELL_MAX_CHARS - 1).replace(/\s+\S*$/, "")}…`;
  }
  return text;
}

/** Normalize for matching the same praised topic again. */
export function workedWellTopicKey(factText: string): string {
  let body = collapseWs(factText).replace(/^worked well:\s*/i, "");
  const arrow = body.indexOf("→");
  if (arrow >= 0) body = body.slice(0, arrow);
  const tokens =
    body
      .toLowerCase()
      .match(/[a-z0-9][a-z0-9.+#-]{1,}/g)
      ?.filter((t) => t.length >= 3 && !/^(the|and|for|with|what|when|where|how|about|from|that|this)$/.test(t)) ??
    [];
  return tokens.slice(0, 6).join(" ");
}

/**
 * Last substantive user ask + model reply before the trailing Cool/Thanks.
 * Returns null when there is nothing useful to reinforce.
 */
export function findPraisedExchange(
  messages: readonly RoleContent[],
  isAckText: (latest: string) => boolean,
): { ask: string; reply: string } | null {
  if (messages.length < 2) return null;
  // Skip the trailing acknowledgment user turn.
  let end = messages.length - 1;
  const last = messages[end];
  if (last?.role === "user" && isAckText(last.content)) end -= 1;

  let reply: string | null = null;
  let replyIdx = -1;
  for (let i = end; i >= 0; i--) {
    const m = messages[i];
    if (!m || (m.role !== "model" && m.role !== "assistant")) continue;
    const body = stripSpeakerPrefix(m.content);
    if (!body || isScrubbedModelReply(body)) continue;
    // Ignore tiny ack-style model closers.
    if (body.length < 12) continue;
    reply = body;
    replyIdx = i;
    break;
  }
  if (!reply || replyIdx < 0) return null;

  for (let i = replyIdx - 1; i >= 0; i--) {
    const m = messages[i];
    if (!m || m.role !== "user") continue;
    const body = stripSpeakerPrefix(m.content);
    if (!body) continue;
    if (isAckText(body)) continue;
    // Need a real question / ask, not a one-word nudge.
    if (body.length < 8) continue;
    return { ask: body, reply };
  }
  return null;
}

export type PraisedFactLike = {
  text: string;
  created: string;
  updated: string;
  weight: number;
};

/**
 * Insert or bump a Worked well fact. Returns the new ## Facts section body
 * (fact lines only) and whether anything changed.
 */
export function mergeWorkedWellFact(input: {
  existing: readonly PraisedFactLike[];
  gistText: string;
  today: string;
  bump: (fact: PraisedFactLike, today: string) => PraisedFactLike;
  create: (text: string, today: string, weight?: number) => PraisedFactLike;
  format: (fact: PraisedFactLike) => string;
  maxWeight?: number;
}): { factLines: string; action: "added" | "bumped" | "unchanged"; fact: PraisedFactLike } {
  const key = workedWellTopicKey(input.gistText);
  const maxWeight = input.maxWeight ?? 5;
  const facts = input.existing.map((f) => ({ ...f }));

  if (key) {
    const idx = facts.findIndex(
      (f) =>
        /^worked well:/i.test(f.text) && workedWellTopicKey(f.text) === key,
    );
    if (idx >= 0) {
      const prev = facts[idx];
      if (prev.updated === input.today && prev.weight >= maxWeight) {
        return {
          factLines: facts.map(input.format).join("\n"),
          action: "unchanged",
          fact: prev,
        };
      }
      const next = input.bump(prev, input.today);
      // Refresh gist wording when bumped so the index shows the latest reply shape.
      facts[idx] = { ...next, text: collapseWs(input.gistText) };
      return {
        factLines: facts.map(input.format).join("\n"),
        action: "bumped",
        fact: facts[idx],
      };
    }
  }

  const created = input.create(collapseWs(input.gistText), input.today, 1);
  facts.push(created);
  return {
    factLines: facts.map(input.format).join("\n"),
    action: "added",
    fact: created,
  };
}
