import { NextResponse } from "next/server";
import { ingestUxEvent, obsAck } from "@/lib/obs";
import { parseUxEventPayload } from "@/lib/ux-format";

/**
 * Board / AI clients post allowlisted behavior events here so wall actions
 * land in TrueNAS / Docker stdout (grep `[fb-ux]`). Props are re-scrubbed
 * server-side; unknown event names are rejected.
 */
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const payload = parseUxEventPayload(raw);
  if (!payload) {
    return NextResponse.json({ error: "Invalid ux event" }, { status: 400 });
  }
  ingestUxEvent(payload);
  return obsAck();
}
