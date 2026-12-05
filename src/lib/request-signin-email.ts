import type { NextRequest } from "next/server";
import { getGoogleSignInSession } from "./google-signin-sessions";
import { getUserSessionCookieName } from "./security-gate";

/** Signed-in Google email from `fb_user`, or null when unlocked / wall cookie missing. */
export async function signedInEmailFromRequest(
  request: NextRequest | Request,
): Promise<string | null> {
  const cookie =
    "cookies" in request && typeof request.cookies?.get === "function"
      ? request.cookies.get(getUserSessionCookieName())?.value
      : undefined;
  const session = await getGoogleSignInSession(cookie);
  return session?.email ?? null;
}
