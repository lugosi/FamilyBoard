import { NextRequest, NextResponse } from "next/server";
import { getAppOrigin, getGoogleSignInRedirectUri } from "@/lib/app-url";
import {
  exchangeGoogleSignInCode,
  isEmailAllowlisted,
  isGoogleSignInConfigured,
} from "@/lib/google-signin";
import {
  getGoogleSignInStateCookieName,
  parseGoogleSignInOAuthState,
  safeNextPath,
} from "@/lib/google-signin-oauth-state";
import { createGoogleSignInSession } from "@/lib/google-signin-sessions";
import { isSharedWallGoogleEmail } from "@/lib/board-wall-google";
import { logUxEvent } from "@/lib/obs";
import { getUserSessionCookieName } from "@/lib/security-gate";
import type { UxActor, UxPlatform } from "@/lib/ux-format";

function anonActor(): UxActor {
  return { email: null, sub: null, role: "anon" };
}

function actorFromIdentity(identity: {
  email: string;
  sub?: string;
}): UxActor {
  const wall = isSharedWallGoogleEmail(identity.email);
  return {
    email: identity.email.trim().toLowerCase(),
    sub: identity.sub ?? null,
    role: wall ? "wall" : "member",
  };
}

function platformForActor(actor: UxActor): UxPlatform {
  return actor.role === "wall" ? "wall" : "desktop";
}

function unlockErrorRedirect(
  request: Request,
  code: string,
  nextPath: string,
  actor: UxActor = anonActor(),
): NextResponse {
  logUxEvent({
    kind: "ux",
    name: "auth.signin_error",
    props: { code: code.slice(0, 48) },
    actor,
    platform: platformForActor(actor),
  });
  const url = new URL("/unlock", getAppOrigin(request));
  url.searchParams.set("error", code);
  if (nextPath && nextPath !== "/") {
    url.searchParams.set("next", nextPath);
  }
  const response = NextResponse.redirect(url);
  response.cookies.set({
    name: getGoogleSignInStateCookieName(),
    value: "",
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const oauthError = url.searchParams.get("error");
  const stateParam = url.searchParams.get("state");
  const cookieNonce = request.cookies.get(getGoogleSignInStateCookieName())
    ?.value;
  const parsed = parseGoogleSignInOAuthState(stateParam, cookieNonce);
  const nextPath = safeNextPath(parsed?.next);

  if (!isGoogleSignInConfigured()) {
    return unlockErrorRedirect(request, "signin_disabled", nextPath);
  }

  if (oauthError) {
    return unlockErrorRedirect(
      request,
      oauthError === "access_denied" ? "access_denied" : "oauth_error",
      nextPath,
    );
  }

  if (!parsed) {
    return unlockErrorRedirect(request, "invalid_state", nextPath);
  }

  if (!code) {
    return unlockErrorRedirect(request, "missing_code", nextPath);
  }

  let identity;
  try {
    identity = await exchangeGoogleSignInCode({
      redirectUri: getGoogleSignInRedirectUri(request),
      code,
    });
  } catch (e) {
    const message = e instanceof Error ? e.message : "token_exchange_failed";
    const codeKey =
      message === "email_unverified"
        ? "email_unverified"
        : message === "missing_profile"
          ? "missing_profile"
          : "token_exchange_failed";
    return unlockErrorRedirect(request, codeKey, nextPath);
  }

  if (!isEmailAllowlisted(identity.email)) {
    return unlockErrorRedirect(request, "not_allowlisted", nextPath, {
      email: identity.email.trim().toLowerCase(),
      sub: identity.sub ?? null,
      role: "anon",
    });
  }

  const { token, maxAgeSeconds } = await createGoogleSignInSession(identity);
  const actor = actorFromIdentity(identity);
  logUxEvent({
    kind: "ux",
    name: "auth.signin_ok",
    props: { wall: actor.role === "wall" },
    actor,
    platform: platformForActor(actor),
  });
  const destination = new URL(nextPath, getAppOrigin(request));
  const response = NextResponse.redirect(destination);
  response.cookies.set({
    name: getGoogleSignInStateCookieName(),
    value: "",
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  response.cookies.set({
    name: getUserSessionCookieName(),
    value: token,
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: maxAgeSeconds,
  });
  return response;
}
