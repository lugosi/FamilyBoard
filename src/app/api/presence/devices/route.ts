import { NextResponse } from "next/server";
import {
  getPresenceDeviceMappings,
  savePresenceDeviceMappings,
} from "@/lib/presence";

export async function GET() {
  const { people, wikiConfigured, awayAfterMs } =
    await getPresenceDeviceMappings();
  return NextResponse.json({ people, wikiConfigured, awayAfterMs });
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
  return NextResponse.json({
    people: result.people,
    awayAfterMs: result.awayAfterMs,
    wikiConfigured: true,
  });
}
