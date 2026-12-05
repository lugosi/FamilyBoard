/** Per-person Google Sign-In session (separate from household Link Google tokens). */
const USER_SESSION_COOKIE_NAME = "fb_user";
/** Legacy shared-code unlock cookie — cleared on sign-out; no longer minted. */
const LEGACY_GATE_COOKIE_NAME = "fb_gate";

export function getUserSessionCookieName(): string {
  return USER_SESSION_COOKIE_NAME;
}

/** Cookie name for leftover access-code sessions from older deploys. */
export function getLegacyGateCookieName(): string {
  return LEGACY_GATE_COOKIE_NAME;
}

/**
 * Board is locked when Google Sign-In allowlist unlock is configured.
 * Proxy accepts a valid `fb_user` session only.
 */
export function isBoardLocked(googleSignInConfigured: boolean): boolean {
  return googleSignInConfigured;
}
