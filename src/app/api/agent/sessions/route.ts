import { NextRequest, NextResponse } from "next/server";
import { requireSharedChatSessionsAccess } from "@/lib/agent-chat-sessions-access";
import {
  getOrCreatePrimaryChatSession,
  listChatSessions,
} from "@/lib/agent-chat-sessions";

export async function GET(request: NextRequest) {
  const gate = await requireSharedChatSessionsAccess(request);
  if (!gate.ok) return gate.response;
  const sessions = await listChatSessions();
  return NextResponse.json({ sessions });
}

/** Ensure the single shared wall chat thread exists (no multi-session create). */
export async function POST(request: NextRequest) {
  const gate = await requireSharedChatSessionsAccess(request);
  if (!gate.ok) return gate.response;
  // Body is optional; title is ignored — wall chat is one stream.
  try {
    await request.json();
  } catch {
    /* empty body is fine */
  }
  const session = await getOrCreatePrimaryChatSession();
  return NextResponse.json({ session });
}
