const SESSION_COOKIE_NAME = "fb_gate";
/** Per-person Google Sign-In session (separate from household Link Google tokens). */
const USER_SESSION_COOKIE_NAME = "fb_user";
const MAX_CODE_LENGTH = 256;

export type GateConfig = {
  code: string;
  secret: string;
};

export function getGateConfig(): GateConfig | null {
  const code = process.env.BOARD_ACCESS_CODE?.trim();
  const secret = process.env.BOARD_ACCESS_SECRET?.trim();
  if (!code || !secret) {
    return null;
  }
  return { code, secret };
}

export function getSessionCookieName(): string {
  return SESSION_COOKIE_NAME;
}

export function getUserSessionCookieName(): string {
  return USER_SESSION_COOKIE_NAME;
}

/**
 * Board is locked when Google Sign-In allowlist unlock is configured and/or
 * the optional shared access code is configured. Proxy accepts either a valid
 * `fb_user` (Google Sign-In, preferred) or `fb_gate` (code backup) session.
 */
export function isBoardLocked(googleSignInConfigured: boolean): boolean {
  return googleSignInConfigured || getGateConfig() != null;
}

export function normalizeUserCode(value: unknown): string {
  if (typeof value !== "string") {
    return "";
  }
  const trimmed = value.trim();
  if (trimmed.length > MAX_CODE_LENGTH) {
    return trimmed.slice(0, MAX_CODE_LENGTH);
  }
  return trimmed;
}
