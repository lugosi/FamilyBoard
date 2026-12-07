/** Browser helpers for attributable behavior events → `[fb-ux]` server logs. */

import {
  formatUxLine,
  isUxEventName,
  resolveUxPlatform,
  sanitizeUxActor,
  sanitizeUxEmail,
  sanitizeUxProps,
  sanitizeUxSub,
  type UxActor,
  type UxEvent,
  type UxEventName,
  type UxPlatform,
  type UxProps,
} from "./ux-format";

export type { UxActor, UxEventName, UxPlatform, UxProps };

let cachedActor: UxActor = { email: null, sub: null, role: "anon" };
let contextPromise: Promise<void> | null = null;

function isPhoneClient(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia("(max-width: 767px)").matches) return true;
  } catch {
    /* ignore */
  }
  try {
    const ua = navigator.userAgent || "";
    return /Android|iPhone|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(
      ua,
    );
  } catch {
    return false;
  }
}

function currentPlatform(): UxPlatform {
  return resolveUxPlatform({
    role: cachedActor.role,
    phoneClient: isPhoneClient(),
  });
}

/**
 * Update the session identity used on every subsequent `trackUx` call.
 * Prefer calling after `/api/auth/me` or `/api/auth/status` resolves.
 */
export function setUxActor(partial: {
  email?: string | null;
  sub?: string | null;
  /** When true, treat as shared wall account (teslaziggy / BOARD_WALL_GOOGLE_EMAIL). */
  wall?: boolean;
  signedIn?: boolean;
}): void {
  const email = sanitizeUxEmail(partial.email ?? null);
  const sub = sanitizeUxSub(partial.sub ?? null);
  const signedIn = partial.signedIn ?? Boolean(email || sub);
  const role: UxActor["role"] = !signedIn
    ? "anon"
    : partial.wall
      ? "wall"
      : "member";
  cachedActor = sanitizeUxActor({
    email: signedIn ? email : null,
    sub: signedIn ? sub : null,
    role,
  });
}

/** Clear identity after sign-out. */
export function clearUxActor(): void {
  cachedActor = { email: null, sub: null, role: "anon" };
}

/**
 * Fetch `/api/auth/me` + `/api/auth/status` once and cache actor.
 * Safe to call repeatedly; concurrent calls share one in-flight request.
 */
export function ensureUxContext(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (contextPromise) return contextPromise;
  contextPromise = (async () => {
    try {
      const [meRes, statusRes] = await Promise.all([
        fetch("/api/auth/me"),
        fetch("/api/auth/status"),
      ]);
      const me = meRes.ok
        ? ((await meRes.json()) as {
            signedIn?: boolean;
            identity?: { email?: string; sub?: string } | null;
          })
        : null;
      const status = statusRes.ok
        ? ((await statusRes.json()) as {
            signedInGoogle?: { email?: string } | null;
            chatSessionsEnabled?: boolean;
          })
        : null;

      const email =
        me?.identity?.email ?? status?.signedInGoogle?.email ?? null;
      const sub = me?.identity?.sub ?? null;
      const signedIn = Boolean(me?.signedIn || status?.signedInGoogle?.email);
      // When signed in, chatSessionsEnabled means wall account; when not signed
      // in it is true for unlocked boards — treat that as anon, not wall.
      const wall = signedIn && status?.chatSessionsEnabled === true;
      setUxActor({ email, sub, signedIn, wall });
    } catch {
      /* keep prior / anon */
    }
  })().finally(() => {
    // Allow refresh later (e.g. after sign-in).
    window.setTimeout(() => {
      contextPromise = null;
    }, 30_000);
  });
  return contextPromise;
}

function buildEvent(
  name: UxEventName,
  props?: UxProps,
  opts?: { actor?: Partial<UxActor>; platform?: UxPlatform },
): UxEvent {
  const actor = sanitizeUxActor({
    ...cachedActor,
    ...(opts?.actor ?? {}),
  });
  const platform =
    opts?.platform ??
    resolveUxPlatform({
      role: actor.role,
      phoneClient: isPhoneClient(),
    });
  return {
    kind: "ux",
    name,
    props: sanitizeUxProps(props),
    actor,
    platform,
  };
}

/** Fire-and-forget UX event (allowlisted names; actor + platform always set). */
export function trackUx(
  name: UxEventName | string,
  props?: UxProps,
  opts?: { actor?: Partial<UxActor>; platform?: UxPlatform },
): void {
  if (!isUxEventName(name)) return;
  // Kick a background refresh if we still look anon (first paint).
  if (cachedActor.role === "anon" && !cachedActor.email) {
    void ensureUxContext();
  }
  const event = buildEvent(name, props, opts);
  try {
    console.debug(formatUxLine(event));
  } catch {
    /* ignore */
  }
  try {
    void fetch("/api/obs/ux", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(event),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}

/** Current cached platform (for tests / callers). */
export function getUxPlatform(): UxPlatform {
  return currentPlatform();
}
