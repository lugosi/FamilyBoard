import { NextRequest, NextResponse } from "next/server";
import { revokeGoogleSignInSession } from "@/lib/google-signin-sessions";
import {
  getLegacyGateCookieName,
  getUserSessionCookieName,
} from "@/lib/security-gate";

function clearCookie(response: NextResponse, name: string): void {
  response.cookies.set({
    name,
    value: "",
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
}

/**
 * Clear Google Sign-In (`fb_user`) unlock for this browser, and drop any
 * leftover legacy access-code cookie (`fb_gate`). Client should go to `/unlock`.
 * Does not unlink household Link Google / Spotify / etc.
 */
export async function POST(request: NextRequest) {
  const userCookieName = getUserSessionCookieName();
  const userToken = request.cookies.get(userCookieName)?.value;

  await revokeGoogleSignInSession(userToken);

  const response = NextResponse.json({ ok: true });
  clearCookie(response, userCookieName);
  // Older deploys minted fb_gate; clear it so passphrase sessions cannot linger.
  clearCookie(response, getLegacyGateCookieName());
  return response;
}
