/**
 * Pure helpers for the installed-mobile PWA logo splash.
 * Keep timing + eligibility here so Node tests can cover them without DOM.
 */

/** Phone shell breakpoint — matches AppShell / mobile-nav. */
export const PWA_SPLASH_MOBILE_MQ = "(max-width: 767px)";

/** Once shown, keep a short beat so fast hydrations do not blink. */
export const PWA_SPLASH_MIN_MS = 480;

/** Hard cap so a slow shell never blocks the phone. */
export const PWA_SPLASH_MAX_MS = 1400;

/** CSS fade-out duration (keep in sync with globals.css). */
export const PWA_SPLASH_FADE_MS = 280;

export type PwaSplashEligibility = {
  standalone: boolean;
  mobileViewport: boolean;
};

/** Installed mobile PWA only — skip desktop wall / Pi browser windows. */
export function shouldShowPwaLogoSplash(
  input: PwaSplashEligibility,
): boolean {
  return input.standalone && input.mobileViewport;
}

/**
 * Delay from `now` until the splash may start leaving.
 * Honors min-visible + max-cap so ready-before-min waits, and late ready is cut.
 */
export function pwaSplashLeaveDelayMs(input: {
  startedAt: number;
  readyAt: number | null;
  now: number;
  minMs?: number;
  maxMs?: number;
}): number {
  const minMs = input.minMs ?? PWA_SPLASH_MIN_MS;
  const maxMs = input.maxMs ?? PWA_SPLASH_MAX_MS;
  const elapsed = Math.max(0, input.now - input.startedAt);
  const maxRemain = Math.max(0, maxMs - elapsed);

  if (input.readyAt == null) return maxRemain;

  const sinceReady = Math.max(0, input.now - input.readyAt);
  const readyElapsed = Math.max(0, input.readyAt - input.startedAt);
  const minRemain = Math.max(0, minMs - readyElapsed - sinceReady);
  // Ready path: wait out the min beat, but never past the hard cap.
  return Math.min(minRemain, maxRemain);
}

export function detectPwaStandalone(
  win: Pick<Window, "matchMedia" | "navigator">,
): boolean {
  const nav = win.navigator as Navigator & { standalone?: boolean };
  return (
    win.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

export function detectPwaMobileViewport(
  win: Pick<Window, "matchMedia">,
): boolean {
  return win.matchMedia(PWA_SPLASH_MOBILE_MQ).matches;
}
