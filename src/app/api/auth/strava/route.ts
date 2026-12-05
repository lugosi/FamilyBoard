import { NextRequest, NextResponse } from "next/server";
import { getGoogleSignInSession } from "@/lib/google-signin-sessions";
import { resolveStravaActorForGoogleEmail } from "@/lib/personal-context";
import { getUserSessionCookieName } from "@/lib/security-gate";
import {
  boardAccountKey,
  buildStravaAuthorizeUrl,
  emailAccountKey,
  isStravaConfigured,
  parseAccountKey,
  slackAccountKey,
} from "@/lib/strava";

/**
 * Start Strava OAuth for a specific person.
 * Query:
 * - account=email:<addr> | board:<member> | slack:<userId>
 * - email= / member= / slack_user= shortcuts
 * - name= optional display name
 * - return=/path optional return path after link
 *
 * When Google Sign-In is present and no explicit account is given, uses email:…
 * and migrates any known slack:/board: aliases first.
 */
export async function GET(request: NextRequest) {
  if (!isStravaConfigured()) {
    return NextResponse.json(
      { error: "Set STRAVA_CLIENT_ID and STRAVA_CLIENT_SECRET" },
      { status: 501 },
    );
  }

  const url = new URL(request.url);
  const rawAccount = url.searchParams.get("account");
  const emailParam = url.searchParams.get("email");
  const member = url.searchParams.get("member");
  const slackUser = url.searchParams.get("slack_user");
  const displayName = url.searchParams.get("name")?.trim() || undefined;
  const returnPath = url.searchParams.get("return")?.trim() || "/?tab=ai";

  const signIn = await getGoogleSignInSession(
    request.cookies.get(getUserSessionCookieName())?.value,
  );

  let accountKey = parseAccountKey(rawAccount) ?? parseAccountKey(emailParam);
  try {
    if (!accountKey && emailParam) accountKey = emailAccountKey(emailParam);
    if (!accountKey && member) accountKey = boardAccountKey(member);
    if (!accountKey && slackUser) accountKey = slackAccountKey(slackUser);
    if (!accountKey && signIn?.email) {
      const resolved = await resolveStravaActorForGoogleEmail({
        email: signIn.email,
        displayName: displayName || signIn.name || signIn.email,
      });
      accountKey = resolved.accountKey;
    }
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "invalid_account" },
      { status: 400 },
    );
  }
  if (!accountKey) {
    return NextResponse.json(
      {
        error:
          "Provide account=email:…|board:…|slack:… (or email= / member= / slack_user=), or Sign In with Google",
      },
      { status: 400 },
    );
  }

  // Prefer email canonical + aliases before authorize (does not skip OAuth).
  if (accountKey.startsWith("email:")) {
    try {
      const resolved = await resolveStravaActorForGoogleEmail({
        email: accountKey.slice("email:".length),
        displayName: displayName || signIn?.name || accountKey.slice("email:".length),
      });
      accountKey = resolved.accountKey;
    } catch {
      /* proceed with the parsed email key */
    }
  }

  try {
    const authorizeUrl = buildStravaAuthorizeUrl({
      request,
      accountKey,
      displayName:
        displayName ||
        signIn?.name ||
        accountKey.replace(/^(email|board|slack):/, ""),
      returnPath,
    });
    return NextResponse.redirect(authorizeUrl);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "strava_oauth_failed" },
      { status: 500 },
    );
  }
}
