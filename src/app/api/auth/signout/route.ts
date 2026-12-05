import { NextRequest, NextResponse } from "next/server";
import { revokeGateSession } from "@/lib/gate-sessions";
import { revokeGoogleSignInSession } from "@/lib/google-signin-sessions";
import {
  getGateConfig,
  getSessionCookieName,
  getUserSessionCookieName,
} from "@/lib/security-gate";

function clearCookie(
  response: NextResponse,
  name: string,
): void {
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
 * Clear Google Sign-In (`fb_user`) and/or access-code (`fb_gate`) unlock
 * sessions for this browser, then the client should go to `/unlock`.
 * Does not unlink household Link Google / Spotify / etc.
 */
export async function POST(request: NextRequest) {
  const userCookieName = getUserSessionCookieName();
  const gateCookieName = getSessionCookieName();
  const userToken = request.cookies.get(userCookieName)?.value;
  const gateToken = request.cookies.get(gateCookieName)?.value;

  await revokeGoogleSignInSession(userToken);

  const gateConfig = getGateConfig();
  if (gateConfig) {
    await revokeGateSession(gateToken, gateConfig);
  }

  const response = NextResponse.json({ ok: true });
  clearCookie(response, userCookieName);
  clearCookie(response, gateCookieName);
  return response;
}
