import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { isGoogleSignInConfigured } from "./google-signin";
import {
  getGoogleSignInSession,
  type GoogleSignInSession,
} from "./google-signin-sessions";
import { getUserSessionCookieName } from "./security-gate";

export type ObsExportAuth =
  | { ok: true; session: GoogleSignInSession | null }
  | { ok: false; response: NextResponse };

/**
 * Household Sign-In gate for shared observability export.
 * - Production (allowlist configured): require valid `fb_user` session.
 * - Local/dev (allowlist empty → Sign-In off, board unlocked): allow.
 */
export async function requireObsExportAccess(
  request: NextRequest | Request,
): Promise<ObsExportAuth> {
  if (!isGoogleSignInConfigured()) {
    return { ok: true, session: null };
  }
  const cookie =
    "cookies" in request && typeof request.cookies?.get === "function"
      ? request.cookies.get(getUserSessionCookieName())?.value
      : undefined;
  const session = await getGoogleSignInSession(cookie);
  if (!session) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Sign-In required to read observability logs" },
        { status: 401 },
      ),
    };
  }
  return { ok: true, session };
}
