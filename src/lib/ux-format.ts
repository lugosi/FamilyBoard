/**
 * Privacy-conscious product behavior events (client → server → stdout).
 * Grep TrueNAS/Docker: `[fb-ux]`.
 *
 * Never include: emails, names, chat/prompt text, calendar titles, URLs with
 * tokens, raw device addresses, or free-form user input.
 */

export const FB_UX_PREFIX = "[fb-ux]";

/** Allowlisted event names only — unknown names are dropped. */
export const UX_EVENT_NAMES = [
  "shell.tab",
  "shell.mobile",
  "shell.ai_view",
  "shell.settings",
  "shell.ask",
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

export type UxEvent = {
  kind: "ux";
  name: UxEventName;
  props?: UxProps;
  /** Coarse client hint only: wall kiosk / phone / desktop — never identity. */
  surface?: "wall" | "phone" | "desktop";
};

const MAX_PROP_KEYS = 8;
const MAX_PROP_STR = 48;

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
    if (
      lower.includes("email") ||
      lower.includes("name") ||
      lower.includes("prompt") ||
      lower.includes("text") ||
      lower.includes("content") ||
      lower.includes("title") ||
      lower.includes("token")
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
  const surface =
    o.surface === "wall" || o.surface === "phone" || o.surface === "desktop"
      ? o.surface
      : undefined;
  return {
    kind: "ux",
    name: o.name,
    props: sanitizeUxProps(o.props),
    surface,
  };
}

export function formatUxLine(event: UxEvent): string {
  const ts = new Date().toISOString();
  return `${FB_UX_PREFIX} ${JSON.stringify({
    ts,
    kind: "ux",
    name: event.name,
    props: event.props ?? null,
    surface: event.surface ?? null,
  })}`;
}

export function shouldLogUx(mode: string | undefined | null): boolean {
  const m = (mode ?? "1").trim().toLowerCase();
  return !(m === "0" || m === "off" || m === "false");
}
