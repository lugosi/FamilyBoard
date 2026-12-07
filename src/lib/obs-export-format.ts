/**
 * Leaf privacy scrubber for shared observability export (no relative imports —
 * so `node --test` can load this file the same way as obs-format / ux-format).
 *
 * Stdout may still include allowlist email; board/API/agent export must not.
 */

import { createHash } from "crypto";

export type ScrubbedUxActor = {
  role: "wall" | "member" | "anon";
  actorHash: string | null;
};

const EMAIL_IN_TEXT =
  /[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+/gi;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/gi;
const TOKENISH_RE =
  /\b(?:ya29\.|xox[baprs]-|ghp_|gho_|sk-)[A-Za-z0-9._\-]+/g;

/** Stable anonymized actor id for export (never reverse to email). */
export function hashUxActorId(
  email: string | null | undefined,
  sub: string | null | undefined,
): string | null {
  const seed = (email?.trim() || sub?.trim() || "").toLowerCase();
  if (!seed) return null;
  return createHash("sha256")
    .update(`fb-obs-actor:v1:${seed}`, "utf8")
    .digest("hex")
    .slice(0, 12);
}

export function scrubUxActorForExport(actor: {
  email: string | null;
  sub: string | null;
  role: "wall" | "member" | "anon";
}): ScrubbedUxActor {
  return {
    role: actor.role,
    actorHash: hashUxActorId(actor.email, actor.sub),
  };
}

/** Redact emails / bearer / common token prefixes from free-form strings. */
export function scrubObsText(raw: string | null | undefined, max = 200): string | null {
  if (typeof raw !== "string" || !raw) return null;
  const cleaned = raw
    .replace(EMAIL_IN_TEXT, "[email]")
    .replace(BEARER_RE, "Bearer [token]")
    .replace(TOKENISH_RE, "[token]")
    .slice(0, max);
  return cleaned || null;
}

export function scrubPropsForExport(
  props: Record<string, string | number | boolean | null> | undefined | null,
): Record<string, string | number | boolean | null> | null {
  if (!props) return null;
  const out: Record<string, string | number | boolean | null> = {};
  for (const [k, v] of Object.entries(props)) {
    const lower = k.toLowerCase();
    if (
      lower.includes("email") ||
      lower.includes("name") ||
      lower.includes("prompt") ||
      lower.includes("text") ||
      lower.includes("content") ||
      lower.includes("title") ||
      lower.includes("token") ||
      lower === "sub"
    ) {
      continue;
    }
    if (typeof v === "string") {
      out[k] = scrubObsText(v, 48) ?? "";
    } else {
      out[k] = v;
    }
  }
  return Object.keys(out).length ? out : null;
}

/** True when a scrubbed payload still contains raw email-shaped strings (tests). */
export function exportContainsRawEmail(value: unknown): boolean {
  const s = JSON.stringify(value);
  EMAIL_IN_TEXT.lastIndex = 0;
  return EMAIL_IN_TEXT.test(s);
}
