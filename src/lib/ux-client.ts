/** Browser helpers for privacy-safe behavior events → `[fb-ux]` server logs. */

import {
  formatUxLine,
  isUxEventName,
  sanitizeUxProps,
  type UxEvent,
  type UxEventName,
  type UxProps,
} from "./ux-format";

export type { UxEventName, UxProps };

function detectSurface(): UxEvent["surface"] {
  if (typeof window === "undefined") return undefined;
  try {
    if (window.matchMedia("(max-width: 767px)").matches) return "phone";
    // Wall kiosk is desktop-class; callers may override with surface: "wall".
    return "desktop";
  } catch {
    return "desktop";
  }
}

/** Fire-and-forget UX event (allowlisted names only; props scrubbed). */
export function trackUx(
  name: UxEventName | string,
  props?: UxProps,
  opts?: { surface?: UxEvent["surface"] },
): void {
  if (!isUxEventName(name)) return;
  const event: UxEvent = {
    kind: "ux",
    name,
    props: sanitizeUxProps(props),
    surface: opts?.surface ?? detectSurface(),
  };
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
