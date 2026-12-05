/**
 * Shared wall / kiosk Google account(s) that keep multi-session web chat history
 * in `DATA_DIR/agent-chat-sessions.json`. Other signed-in people use personal
 * `.context` instead (no saved session list).
 *
 * Env: `BOARD_WALL_GOOGLE_EMAIL` (comma-separated). Default: `teslaziggy@gmail.com`.
 */

const WALL_EMAIL_ENV = "BOARD_WALL_GOOGLE_EMAIL";
const DEFAULT_WALL_GOOGLE_EMAIL = "teslaziggy@gmail.com";

export function normalizeWallGoogleEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function parseWallGoogleEmails(
  raw: string | undefined = process.env[WALL_EMAIL_ENV],
): string[] {
  const source = raw?.trim() ? raw : DEFAULT_WALL_GOOGLE_EMAIL;
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of source.split(/[,;\s]+/)) {
    const email = normalizeWallGoogleEmail(part);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out.length ? out : [DEFAULT_WALL_GOOGLE_EMAIL];
}

export function isSharedWallGoogleEmail(
  email: string | null | undefined,
): boolean {
  if (!email) return false;
  return parseWallGoogleEmails().includes(normalizeWallGoogleEmail(email));
}

/**
 * Persist / list shared web chat sessions only for the wall account (or when
 * nobody is signed in — local/dev unlocked board). Personal Google Sign-In
 * users rely on `.context` open-loops instead.
 */
export function canPersistSharedChatSessions(
  signedInEmail: string | null | undefined,
): boolean {
  if (!signedInEmail) return true;
  return isSharedWallGoogleEmail(signedInEmail);
}
