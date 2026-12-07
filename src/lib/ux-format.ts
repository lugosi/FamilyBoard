/**
 * Household product behavior events (client → server → stdout).
 * Grep TrueNAS/Docker: `[fb-ux]`.
 *
 * Every event includes attributable **actor** (allowlist email / Google sub +
 * wall|member|anon) and **platform** (wall|phone|desktop). Still never log
 * chat/prompt text, calendar titles, tokens, or free-form user input.
 */

export const FB_UX_PREFIX = "[fb-ux]";

/** Allowlisted event names only — unknown names are dropped. */
export const UX_EVENT_NAMES = [
  "shell.tab",
  "shell.mobile",
  "shell.ai_view",
  "shell.settings",
  "shell.ask",
  "shell.clip_to_chat",
  "shell.visibility",
  "auth.signin_start",
  "auth.signin_error",
  "auth.signin_ok",
  "auth.signout",
  "chat.send",
  "widget.collapse",
  "widget.arrange",
  "widget.enable",
  "widget.action",
] as const;

export type UxEventName = (typeof UX_EVENT_NAMES)[number];

const UX_NAME_SET = new Set<string>(UX_EVENT_NAMES);

export type UxProps = Record<string, string | number | boolean | null>;

/** Who performed the action (household allowlist identity). */
export type UxActor = {
  /** Signed-in Google allowlist email (lowercased), or null if unlocked/anon. */
  email: string | null;
  /** Google `sub` when known (stable id); null if unknown/anon. */
  sub: string | null;
  /** wall = shared kiosk account; member = other Sign-In; anon = unlocked/no session. */
  role: "wall" | "member" | "anon";
};

/** Where the action happened. */
export type UxPlatform = "wall" | "phone" | "desktop";

export type UxEvent = {
  kind: "ux";
  name: UxEventName;
  props?: UxProps;
  /** Required on ingest — filled from session + viewport/UA. */
  actor: UxActor;
  platform: UxPlatform;
};

const MAX_PROP_KEYS = 8;
const MAX_PROP_STR = 48;
const MAX_EMAIL = 120;
const MAX_SUB = 64;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Bucket message length so we never log prompt text. */
export function bucketCharCount(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0";
  if (n <= 50) return "1-50";
  if (n <= 200) return "51-200";
  if (n <= 800) return "201-800";
  return "800+";
}

/** Strip ids/numbers from busy keys (e.g. hue-12 → hue-#). */
export function sanitizeUxActionKey(raw: string): string {
  return String(raw)
    .replace(
      /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi,
      "#",
    )
    .replace(/\d+/g, "#")
    .replace(/[^a-zA-Z0-9._#-]/g, "")
    .slice(0, 64);
}

export function sanitizeUxEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase().slice(0, MAX_EMAIL);
  if (!email || !EMAIL_RE.test(email)) return null;
  return email;
}

export function sanitizeUxSub(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const sub = raw.trim().slice(0, MAX_SUB);
  if (!sub || !/^[a-zA-Z0-9._:-]+$/.test(sub)) return null;
  return sub;
}

export function sanitizeUxActor(raw: unknown): UxActor {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { email: null, sub: null, role: "anon" };
  }
  const o = raw as Record<string, unknown>;
  const role =
    o.role === "wall" || o.role === "member" || o.role === "anon"
      ? o.role
      : "anon";
  return {
    email: sanitizeUxEmail(o.email),
    sub: sanitizeUxSub(o.sub),
    role,
  };
}

export function sanitizeUxPlatform(raw: unknown): UxPlatform {
  if (raw === "wall" || raw === "phone" || raw === "desktop") return raw;
  return "desktop";
}

/**
 * Derive platform from role + coarse client class.
 * Phone viewport/UA wins; else wall account → wall; else desktop.
 */
export function resolveUxPlatform(input: {
  role: UxActor["role"];
  phoneClient: boolean;
}): UxPlatform {
  if (input.phoneClient) return "phone";
  if (input.role === "wall") return "wall";
  return "desktop";
}

function sanitizePropValue(
  key: string,
  value: unknown,
): string | number | boolean | null | undefined {
  if (value === null) return null;
  if (typeof value === "boolean") return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return Math.round(value);
  }
  if (typeof value === "string") {
    const lower = key.toLowerCase();
    // Identity belongs on `actor`, not free-form props.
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
      return undefined;
    }
    return value.slice(0, MAX_PROP_STR);
  }
  return undefined;
}

export function sanitizeUxProps(raw: unknown): UxProps | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: UxProps = {};
  let count = 0;
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= MAX_PROP_KEYS) break;
    const key = k.slice(0, 32);
    const cleaned = sanitizePropValue(key, v);
    if (cleaned === undefined) continue;
    out[key] = cleaned;
    count += 1;
  }
  return count ? out : undefined;
}

export function isUxEventName(name: unknown): name is UxEventName {
  return typeof name === "string" && UX_NAME_SET.has(name);
}

export function parseUxEventPayload(raw: unknown): UxEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.kind !== "ux") return null;
  if (!isUxEventName(o.name)) return null;
  // Accept legacy `surface` as platform alias during rollout.
  const platform = sanitizeUxPlatform(o.platform ?? o.surface);
  return {
    kind: "ux",
    name: o.name,
    props: sanitizeUxProps(o.props),
    actor: sanitizeUxActor(o.actor),
    platform,
  };
}

export function formatUxLine(
  event: UxEvent,
  ts: string = new Date().toISOString(),
): string {
  return `${FB_UX_PREFIX} ${JSON.stringify({
    ts,
    kind: "ux",
    name: event.name,
    actor: event.actor,
    platform: event.platform,
    props: event.props ?? null,
  })}`;
}

export function shouldLogUx(mode: string | undefined | null): boolean {
  const m = (mode ?? "1").trim().toLowerCase();
  return !(m === "0" || m === "off" || m === "false");
}
