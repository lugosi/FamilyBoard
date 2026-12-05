import { NextRequest, NextResponse } from "next/server";
import { isValidGateSession } from "@/lib/gate-sessions";
import { isGoogleSignInConfigured } from "@/lib/google-signin";
import { isValidGoogleSignInSession } from "@/lib/google-signin-sessions";
import { isPwaPublicPath } from "@/lib/mobile-nav";
import {
  getGateConfig,
  getSessionCookieName,
  getUserSessionCookieName,
  isBoardLocked,
} from "@/lib/security-gate";

function isPublicPath(pathname: string): boolean {
  return (
    pathname === "/unlock" ||
    pathname === "/api/unlock" ||
    // Clear unlock cookies even if the session row is already gone.
    pathname === "/api/auth/signout" ||
    // Google Sign-In unlock (separate from household Link Google).
    pathname === "/api/auth/google/signin" ||
    pathname === "/api/auth/google/signin/callback" ||
    pathname === "/api/auth/google/signin/logout" ||
    // OAuth provider redirects back here without the unlock cookie on some browsers.
    pathname === "/api/auth/google/callback" ||
    pathname === "/api/auth/spotify/callback" ||
    pathname === "/api/auth/strava/callback" ||
    pathname === "/api/auth/nest/pcm/callback" ||
    // TrueNAS presence sidecar posts here with PRESENCE_REPORT_TOKEN (validated in-route).
    pathname === "/api/presence/report" ||
    pathname.startsWith("/_next/") ||
    isPwaPublicPath(pathname) ||
    // Public OAuth / branding pages (Google Cloud Console homepage, privacy, terms, logo).
    pathname === "/familyboard" ||
    pathname.startsWith("/familyboard/") ||
    pathname === "/about" ||
    pathname === "/about/" ||
    // Google Search Console HTML ownership file (exact root path Google asked for).
    pathname === "/google58e5344c7c1b7fdc.html" ||
    pathname === "/favicon.ico" ||
    pathname === "/robots.txt" ||
    pathname === "/sitemap.xml"
  );
}

export async function proxy(request: NextRequest) {
  if (isPublicPath(request.nextUrl.pathname)) {
    return NextResponse.next();
  }

  const googleSignInConfigured = isGoogleSignInConfigured();
  if (!isBoardLocked(googleSignInConfigured)) {
    return NextResponse.next();
  }

  const gateConfig = getGateConfig();
  const gateCookie = request.cookies.get(getSessionCookieName())?.value;
  if (gateConfig && (await isValidGateSession(gateCookie, gateConfig))) {
    return NextResponse.next();
  }

  const userCookie = request.cookies.get(getUserSessionCookieName())?.value;
  if (
    googleSignInConfigured &&
    (await isValidGoogleSignInSession(userCookie))
  ) {
    return NextResponse.next();
  }

  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Locked" }, { status: 401 });
  }

  // Google branding wants an ungated homepage at app.lutin.org — send locked
  // visitors to the public FamilyBoard landing (Open the board → /unlock).
  if (
    request.nextUrl.pathname === "/" ||
    request.nextUrl.pathname === ""
  ) {
    return NextResponse.redirect(new URL("/familyboard", request.url));
  }

  const unlockUrl = new URL("/unlock", request.url);
  unlockUrl.searchParams.set(
    "next",
    `${request.nextUrl.pathname}${request.nextUrl.search}`,
  );
  return NextResponse.redirect(unlockUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|.*\\.(?:png|jpg|jpeg|gif|webp|svg|ico)$).*)"],
};
