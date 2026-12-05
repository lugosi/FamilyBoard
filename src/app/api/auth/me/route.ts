import { NextRequest, NextResponse } from "next/server";
import { getGoogleSignInSession } from "@/lib/google-signin-sessions";
import { getUserSessionCookieName } from "@/lib/security-gate";

/** Current Google Sign-In identity (Phase 1). Code-only unlock has no person. */
export async function GET(request: NextRequest) {
  const token = request.cookies.get(getUserSessionCookieName())?.value;
  const session = await getGoogleSignInSession(token);
  if (!session) {
    return NextResponse.json({
      signedIn: false,
      identity: null,
    });
  }
  return NextResponse.json({
    signedIn: true,
    identity: {
      sub: session.sub,
      email: session.email,
      name: session.name,
      picture: session.picture ?? null,
    },
  });
}
