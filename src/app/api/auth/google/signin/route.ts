import { NextRequest, NextResponse } from "next/server";
import { getAppOrigin, getGoogleSignInRedirectUri } from "@/lib/app-url";
import {
  buildGoogleSignInAuthUrl,
  isGoogleSignInConfigured,
} from "@/lib/google-signin";
import {
  getGoogleSignInStateCookieName,
  getGoogleSignInStateMaxAgeSeconds,
  mintGoogleSignInOAuthState,
  safeNextPath,
} from "@/lib/google-signin-oauth-state";
import { isValidGoogleSignInSession } from "@/lib/google-signin-sessions";
import { getUserSessionCookieName } from "@/lib/security-gate";

export async function GET(request: NextRequest) {
  if (!isGoogleSignInConfigured()) {
    return NextResponse.json(
      {
        error:
          "Google Sign-In is not configured. Set GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET and a non-empty BOARD_GOOGLE_ALLOWLIST.",
      },
      { status: 501 },
    );
  }

  const nextPath = safeNextPath(request.nextUrl.searchParams.get("next"));

  // Browser Back can re-hit this start URL after a successful Sign-In. Skip
  // Google when a valid session cookie is already present.
  const existing = request.cookies.get(getUserSessionCookieName())?.value;
  if (await isValidGoogleSignInSession(existing)) {
    return NextResponse.redirect(new URL(nextPath, getAppOrigin(request)));
  }

  const { stateParam, cookieValue } = mintGoogleSignInOAuthState(nextPath);
  const redirectUri = getGoogleSignInRedirectUri(request);
  const url = buildGoogleSignInAuthUrl({
    redirectUri,
    state: stateParam,
  });

  const response = NextResponse.redirect(url);
  response.cookies.set({
    name: getGoogleSignInStateCookieName(),
    value: cookieValue,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: getGoogleSignInStateMaxAgeSeconds(),
  });
  return response;
}
