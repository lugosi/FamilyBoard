import { NextRequest, NextResponse } from "next/server";
import { getNestProjectId, readGoogleTokens } from "@/lib/google";
import { getKnownHueBridgeIp, readHueUsername } from "@/lib/hue";
import { readSpotifyTokens, spotifyTokenHasScope } from "@/lib/spotify";
import { getWeatherCoordinates } from "@/lib/weather";
import { getCatlinkEnvReady, isCatlinkLinked } from "@/lib/catlink";
import { getPetlibroEnvReady, isPetlibroLinked } from "@/lib/petlibro";
import { isGeminiConfigured } from "@/lib/gemini";
import { isWikilmGithubConfigured } from "@/lib/wikilm-github";
import { isSlackConfigured } from "@/lib/slack";
import { getInboxAutoScanMinutes } from "@/lib/background";
import { getConfiguredPublicAppUrl } from "@/lib/app-url";
import { getDailyBriefStatus } from "@/lib/daily-brief";
import {
  getStravaAccount,
  getStravaRedirectUri,
  isStravaConfigured,
  listStravaAccounts,
  listStravaAliases,
  type StravaAccountKey,
} from "@/lib/strava";
import { resolveStravaActorForGoogleEmail } from "@/lib/personal-context";
import {
  shoppingListsSkillPresentInWiki,
  stravaTrainingSkillPresentInWiki,
} from "@/lib/wiki-skill-seeds";
import { presenceConfigured } from "@/lib/presence";
import { canPersistSharedChatSessions } from "@/lib/board-wall-google";
import {
  isGoogleSignInConfigured,
  parseGoogleAllowlist,
} from "@/lib/google-signin";
import { getGoogleSignInSession } from "@/lib/google-signin-sessions";
import { getUserSessionCookieName } from "@/lib/security-gate";
import { resolvePersonalContextLink } from "@/lib/personal-context";

export async function GET(request: NextRequest) {
  const google = await readGoogleTokens();
  const spotify = await readSpotifyTokens();
  const hueIp = await getKnownHueBridgeIp();
  const hueUser = await readHueUsername();
  const weather = getWeatherCoordinates();
  const nestProjectId = getNestProjectId();
  const catlinkLinked = await isCatlinkLinked();
  const petlibroLinked = await isPetlibroLinked();
  const googleLinked = Boolean(google?.refresh_token);
  const stravaConfigured = isStravaConfigured();
  const wikiConfigured = isWikilmGithubConfigured();
  const stravaRedirectUri = getStravaRedirectUri(request);
  let stravaCallbackDomain = "";
  try {
    stravaCallbackDomain = new URL(stravaRedirectUri).hostname;
  } catch {
    stravaCallbackDomain = "";
  }

  let stravaTrainingSkillInWiki = false;
  if (stravaConfigured && wikiConfigured) {
    try {
      stravaTrainingSkillInWiki = await stravaTrainingSkillPresentInWiki();
    } catch {
      stravaTrainingSkillInWiki = false;
    }
  }

  let shoppingListsSkillInWiki = false;
  if (wikiConfigured) {
    try {
      shoppingListsSkillInWiki = await shoppingListsSkillPresentInWiki();
    } catch {
      shoppingListsSkillInWiki = false;
    }
  }

  let dailyBrief: Awaited<ReturnType<typeof getDailyBriefStatus>> | null = null;
  try {
    dailyBrief = await getDailyBriefStatus();
  } catch {
    dailyBrief = null;
  }

  let presenceReady = false;
  try {
    presenceReady = await presenceConfigured();
  } catch {
    presenceReady = false;
  }

  const googleSignInConfigured = isGoogleSignInConfigured();
  const signInSession = googleSignInConfigured
    ? await getGoogleSignInSession(
        request.cookies.get(getUserSessionCookieName())?.value,
      )
    : null;

  let personalContextLink: Awaited<
    ReturnType<typeof resolvePersonalContextLink>
  > = null;
  let stravaActor: {
    accountKey: string;
    linked: boolean;
    migratedFrom: string[];
    slackUserId: string | null;
    peoplePath: string | null;
  } | null = null;
  // Migrate slack:/board: → email: *before* listing accounts so Tools sees the
  // canonical key (and linked: true) on the same status payload.
  if (signInSession?.email) {
    try {
      personalContextLink = await resolvePersonalContextLink(signInSession.email);
    } catch {
      personalContextLink = null;
    }
    if (stravaConfigured) {
      try {
        const resolved = await resolveStravaActorForGoogleEmail({
          email: signInSession.email,
          displayName: signInSession.name || signInSession.email,
        });
        stravaActor = {
          accountKey: resolved.accountKey,
          linked: resolved.linked,
          migratedFrom: resolved.migratedFrom,
          slackUserId: resolved.slackUserId,
          peoplePath: resolved.peoplePath,
        };
      } catch {
        stravaActor = null;
      }
    }
  }

  const stravaAccounts = stravaConfigured
    ? (await listStravaAccounts()).map((a) => ({
        accountKey: a.accountKey,
        displayName: a.displayName,
        athleteName: a.athleteName,
      }))
    : [];
  const stravaAliases = stravaConfigured ? await listStravaAliases() : {};
  // Refresh linked flag after alias migrate (status list is primary keys only).
  if (stravaActor && !stravaActor.linked) {
    stravaActor.linked = Boolean(
      await getStravaAccount(stravaActor.accountKey as StravaAccountKey),
    );
  }

  return NextResponse.json({
    googleLinked,
    googleConfigured: Boolean(
      process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET,
    ),
    /** Household Link Google (calendar / Gmail / Nest) — not Sign-In. */
    googleSignInConfigured,
    /** Count only — never list allowlist emails in the client payload. */
    googleAllowlistCount: parseGoogleAllowlist().length,
    signedInGoogle: signInSession
      ? {
          email: signInSession.email,
          name: signInSession.name,
          picture: signInSession.picture ?? null,
        }
      : null,
    /**
     * How this Sign-In maps onto Slack `.context/<U…>/` via people-page
     * `email:` + `slack:` (null when not signed in).
     */
    personalContextLink,
    /**
     * Shared wall chat thread persistence (wall / unlocked). Personal Sign-In
     * users get false and rely on `.context` instead.
     */
    chatSessionsEnabled: canPersistSharedChatSessions(
      signInSession?.email ?? null,
    ),
    spotifyLinked: Boolean(spotify?.refresh_token),
    spotifyConfigured: Boolean(
      process.env.SPOTIFY_CLIENT_ID && process.env.SPOTIFY_CLIENT_SECRET,
    ),
    /** `null` = legacy token file without scope string; `false` → re-link for Web Player. */
    spotifyHasStreamingScope: spotifyTokenHasScope(spotify?.scope, "streaming"),
    // Username is enough: bridge IP is cached and rediscovered after DHCP changes.
    hueReady: Boolean(hueUser),
    hueBridgeIp: hueIp,
    huePaired: Boolean(hueUser),
    weatherConfigured: Boolean(weather),
    presenceConfigured: presenceReady,
    nestConfigured: Boolean(nestProjectId),
    catlinkLinked,
    catlinkConfigured: catlinkLinked || getCatlinkEnvReady(),
    petlibroLinked,
    petlibroConfigured: petlibroLinked || getPetlibroEnvReady(),
    geminiConfigured: isGeminiConfigured(),
    wikilmGithubConfigured: wikiConfigured,
    gmailReady: googleLinked,
    inboxAutoScanMinutes: getInboxAutoScanMinutes(),
    slackConfigured: isSlackConfigured(),
    stravaConfigured,
    stravaAccounts,
    /** Sign-In user's canonical `email:…` Strava key (+ whether tokens are linked). */
    stravaActor,
    /** Secondary → primary map (`slack:` / `board:` → `email:`). */
    stravaAliases,
    stravaRedirectUri,
    stravaCallbackDomain,
    stravaTrainingSkillInWiki,
    shoppingListsSkillInWiki,
    dailyBrief: dailyBrief
      ? {
          enabled: dailyBrief.enabled,
          webAgent: dailyBrief.webAgent,
          hour: dailyBrief.hour,
          minute: dailyBrief.minute,
          timeZone: dailyBrief.timeZone,
          lastSentDateKey: dailyBrief.lastSentDateKey,
          lastSentAt: dailyBrief.lastSentAt,
          lastError: dailyBrief.lastError,
          slackSubscriberCount: dailyBrief.slackUserIds.length,
          dueSoon: dailyBrief.dueSoon,
        }
      : null,
    publicAppUrl: getConfiguredPublicAppUrl(),
  });
}
