import { NextRequest, NextResponse } from "next/server";
import { revokeGoogleSignInSession } from "@/lib/google-signin-sessions";
import { getUserSessionCookieName } from "@/lib/security-gate";

export async function POST(request: NextRequest) {
  const cookieName = getUserSessionCookieName();
  const token = request.cookies.get(cookieName)?.value;
  await revokeGoogleSignInSession(token);
  const response = NextResponse.json({ ok: true });
  response.cookies.set({
    name: cookieName,
    value: "",
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
