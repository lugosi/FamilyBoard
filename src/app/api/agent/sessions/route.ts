import { NextRequest, NextResponse } from "next/server";
import { requireSharedChatSessionsAccess } from "@/lib/agent-chat-sessions-access";
import {
  createChatSession,
  listChatSessions,
} from "@/lib/agent-chat-sessions";

export async function GET(request: NextRequest) {
  const gate = await requireSharedChatSessionsAccess(request);
  if (!gate.ok) return gate.response;
  const sessions = await listChatSessions();
  return NextResponse.json({ sessions });
}

export async function POST(request: NextRequest) {
  const gate = await requireSharedChatSessionsAccess(request);
  if (!gate.ok) return gate.response;
  let title = "New chat";
  try {
    const body = (await request.json()) as { title?: string };
    if (typeof body.title === "string" && body.title.trim()) {
      title = body.title.trim().slice(0, 80);
    }
  } catch {
    /* empty body is fine */
  }
  const session = await createChatSession(title);
  return NextResponse.json({ session });
}
