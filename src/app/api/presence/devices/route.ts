import { NextResponse } from "next/server";
import {
  getPresenceDeviceMappings,
  savePresenceDeviceMappings,
} from "@/lib/presence";

export async function GET() {
  const { people, wikiConfigured, membersPageFound, membersPath, awayAfterMs } =
    await getPresenceDeviceMappings();
  return NextResponse.json({
    people,
    wikiConfigured,
    membersPageFound,
    membersPath,
    awayAfterMs,
  });
}

export async function PUT(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const result = await savePresenceDeviceMappings(body);
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: result.status });
  }
  const next = await getPresenceDeviceMappings();
  return NextResponse.json({
    people: result.people,
    awayAfterMs: result.awayAfterMs,
    wikiConfigured: next.wikiConfigured,
    membersPageFound: next.membersPageFound,
    membersPath: next.membersPath,
  });
}
