import fs from "fs/promises";
import path from "path";
import { google } from "googleapis";
import { getDataDir } from "./data-dir";

const TOKEN_FILE = "google-tokens.json";

/** Calendar + Nest SDM + Gmail drop-box (read/modify for Processed label) + reading shared Sheets. */
export const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.calendarlist.readonly",
  "https://www.googleapis.com/auth/sdm.service",
  "https://www.googleapis.com/auth/gmail.readonly",
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/spreadsheets.readonly",
];

/** @deprecated Use GOOGLE_OAUTH_SCOPES */
export const GOOGLE_CALENDAR_SCOPES = GOOGLE_OAUTH_SCOPES;

export type StoredGoogleTokens = {
  refresh_token?: string;
  access_token?: string;
  expiry_date?: number;
};

export function requireGoogleOAuthEnv() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("Missing GOOGLE_CLIENT_ID or GOOGLE_CLIENT_SECRET");
  }
  return { clientId, clientSecret };
}

export async function readGoogleTokens(): Promise<StoredGoogleTokens | null> {
  const file = path.join(getDataDir(), TOKEN_FILE);
  try {
    const raw = await fs.readFile(file, "utf-8");
    return JSON.parse(raw) as StoredGoogleTokens;
  } catch {
    return null;
  }
}

export async function writeGoogleTokens(
  incoming: StoredGoogleTokens,
): Promise<void> {
  const existing = (await readGoogleTokens()) ?? {};
  const merged: StoredGoogleTokens = {
    ...existing,
    ...incoming,
    refresh_token:
      incoming.refresh_token ?? existing.refresh_token ?? undefined,
  };
  const file = path.join(getDataDir(), TOKEN_FILE);
  await fs.writeFile(file, JSON.stringify(merged, null, 2), "utf-8");
}

export async function clearGoogleTokens(): Promise<void> {
  const file = path.join(getDataDir(), TOKEN_FILE);
  try {
    await fs.unlink(file);
  } catch {
    /* noop */
  }
}

export function createOAuth2(redirectUri: string) {
  const { clientId, clientSecret } = requireGoogleOAuthEnv();
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

/** Access tokens are usable until ~60s before expiry (matches Spotify/Strava). */
export function isGoogleAccessTokenFresh(
  tokens: StoredGoogleTokens,
  now = Date.now(),
): boolean {
  return Boolean(
    tokens.access_token &&
      tokens.expiry_date &&
      tokens.expiry_date - now > 60_000,
  );
}

/**
 * OAuth2 client for Calendar / Nest / Gmail / Sheets.
 * Reuses a stored access_token when still fresh so each board-poll route does
 * not force a Google token refresh. Persists refreshed credentials on `tokens`.
 */
export async function getOAuth2WithRefresh(redirectUri: string) {
  const tokens = await readGoogleTokens();
  if (!tokens?.refresh_token) {
    throw new Error("Google account not linked");
  }
  const oauth2 = createOAuth2(redirectUri);
  if (isGoogleAccessTokenFresh(tokens)) {
    oauth2.setCredentials({
      refresh_token: tokens.refresh_token,
      access_token: tokens.access_token,
      expiry_date: tokens.expiry_date,
    });
  } else {
    // Only the refresh token — googleapis refreshes on the first API call.
    oauth2.setCredentials({ refresh_token: tokens.refresh_token });
  }
  oauth2.on("tokens", (creds) => {
    void writeGoogleTokens({
      access_token: creds.access_token ?? undefined,
      expiry_date: creds.expiry_date ?? undefined,
      refresh_token: creds.refresh_token ?? undefined,
    }).catch(() => {
      /* disk errors must not break the request */
    });
  });
  return oauth2;
}

/** Refresh access token; clears stored tokens on invalid_grant (stale/wrong OAuth client). */
export async function getGoogleAccessToken(redirectUri: string): Promise<string> {
  const stored = await readGoogleTokens();
  if (stored && isGoogleAccessTokenFresh(stored) && stored.access_token) {
    return stored.access_token;
  }
  const oauth2 = await getOAuth2WithRefresh(redirectUri);
  try {
    const res = await oauth2.getAccessToken();
    const token = res.token?.trim();
    if (!token) throw new Error("Google token unavailable after refresh");
    const expiry = oauth2.credentials.expiry_date ?? undefined;
    await writeGoogleTokens({
      access_token: token,
      expiry_date: expiry,
    });
    return token;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (msg.includes("invalid_grant")) {
      await clearGoogleTokens();
      throw new Error(
        "Google refresh token rejected (invalid_grant). Disconnect Google in FamilyBoard and link again.",
      );
    }
    throw e;
  }
}

export function getCalendarClient(auth: ReturnType<typeof createOAuth2>) {
  return google.calendar({ version: "v3", auth });
}

export function getDefaultCalendarId(): string {
  return process.env.GOOGLE_CALENDAR_ID?.trim() || "primary";
}

/** Family wall-clock zone. Defaults to Pacific — never UTC (the model and board both assume local times). */
export function getDefaultTimeZone(): string {
  return process.env.DEFAULT_TIMEZONE?.trim() || "America/Los_Angeles";
}

export function getNestProjectId(): string | null {
  const id = process.env.GOOGLE_NEST_PROJECT_ID?.trim();
  return id || null;
}
