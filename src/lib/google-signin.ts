import { createOAuth2, requireGoogleOAuthEnv } from "./google";

/** Sign-In only — never grant Calendar/Gmail/Nest via this path. */
export const GOOGLE_SIGNIN_SCOPES = [
  "openid",
  "email",
  "profile",
] as const;

/** Preferred env name for the Sign-In allowlist. */
const ALLOWLIST_ENV = "BOARD_GOOGLE_ALLOWLIST";
/** Alias accepted for the same comma-separated list. */
const ALLOWLIST_ENV_ALIAS = "GOOGLE_SIGNIN_ALLOWLIST";

export type GoogleSignInIdentity = {
  sub: string;
  email: string;
  name: string;
  picture?: string;
};

/**
 * Comma/whitespace-separated emails from BOARD_GOOGLE_ALLOWLIST
 * (or alias GOOGLE_SIGNIN_ALLOWLIST). Empty / unset → Sign-In is disabled
 * (safe default: do not open the board to "any Google account").
 */
export function parseGoogleAllowlist(
  raw: string | undefined = process.env[ALLOWLIST_ENV]?.trim()
    ? process.env[ALLOWLIST_ENV]
    : process.env[ALLOWLIST_ENV_ALIAS],
): string[] {
  if (!raw?.trim()) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of raw.split(/[,;\s]+/)) {
    const email = normalizeAllowlistEmail(part);
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

export function normalizeAllowlistEmail(value: string): string {
  return value.trim().toLowerCase();
}

export {
  canPersistSharedChatSessions,
  isSharedWallGoogleEmail,
  parseWallGoogleEmails,
} from "./board-wall-google";

export function isEmailAllowlisted(
  email: string,
  allowlist: string[] = parseGoogleAllowlist(),
): boolean {
  if (allowlist.length === 0) return false;
  const normalized = normalizeAllowlistEmail(email);
  return allowlist.includes(normalized);
}

/**
 * Sign-In unlock path is on only when the shared OAuth client is set and the
 * allowlist has at least one email. Empty allowlist = disabled.
 */
export function isGoogleSignInConfigured(): boolean {
  try {
    requireGoogleOAuthEnv();
  } catch {
    return false;
  }
  return parseGoogleAllowlist().length > 0;
}

export function createGoogleSignInOAuth2(redirectUri: string) {
  return createOAuth2(redirectUri);
}

export function buildGoogleSignInAuthUrl(opts: {
  redirectUri: string;
  state: string;
}): string {
  const oauth2 = createGoogleSignInOAuth2(opts.redirectUri);
  return oauth2.generateAuthUrl({
    access_type: "online",
    prompt: "select_account",
    scope: [...GOOGLE_SIGNIN_SCOPES],
    include_granted_scopes: false,
    state: opts.state,
  });
}

export async function exchangeGoogleSignInCode(opts: {
  redirectUri: string;
  code: string;
}): Promise<GoogleSignInIdentity> {
  const oauth2 = createGoogleSignInOAuth2(opts.redirectUri);
  const { tokens } = await oauth2.getToken(opts.code);
  if (!tokens.access_token) {
    throw new Error("missing_access_token");
  }
  const res = await fetch("https://openidconnect.googleapis.com/v1/userinfo", {
    headers: { Authorization: `Bearer ${tokens.access_token}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`userinfo_failed_${res.status}`);
  }
  const data = (await res.json()) as {
    sub?: string;
    id?: string;
    email?: string;
    email_verified?: boolean | string;
    name?: string;
    picture?: string;
  };

  const sub = (data.sub || data.id || "").trim();
  const email = normalizeAllowlistEmail(data.email || "");
  const verified =
    data.email_verified === true || data.email_verified === "true";
  if (!sub || !email) {
    throw new Error("missing_profile");
  }
  if (!verified) {
    throw new Error("email_unverified");
  }

  return {
    sub,
    email,
    name: (data.name || "").trim() || email,
    picture: data.picture?.trim() || undefined,
  };
}
