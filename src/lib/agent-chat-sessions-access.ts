import { NextRequest, NextResponse } from "next/server";
import { canPersistSharedChatSessions } from "@/lib/board-wall-google";
import { getGoogleSignInSession } from "@/lib/google-signin-sessions";
import { getUserSessionCookieName } from "@/lib/security-gate";

/**
 * Shared chat sessions (`DATA_DIR/agent-chat-sessions.json`) are for the wall
 * account (and unlocked local/dev). Personal signed-in users get 403.
 */
export async function requireSharedChatSessionsAccess(
  request: NextRequest | Request,
): Promise<{ ok: true } | { ok: false; response: NextResponse }> {
  const cookie =
    "cookies" in request && typeof request.cookies?.get === "function"
      ? request.cookies.get(getUserSessionCookieName())?.value
      : undefined;
  const signIn = await getGoogleSignInSession(cookie);
  if (canPersistSharedChatSessions(signIn?.email ?? null)) {
    return { ok: true };
  }
  return {
    ok: false,
    response: NextResponse.json(
      {
        error: "chat_sessions_disabled",
        detail:
          "Saved chat sessions are only for the shared wall account. Personal Sign-In uses .context memory instead.",
      },
      { status: 403 },
    ),
  };
}
