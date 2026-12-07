import { NextResponse } from "next/server";
import { ingestBoardObs, obsAck } from "@/lib/obs";
import { parseBoardObsPayload } from "@/lib/obs-format";

/**
 * Board client posts each completed fetchBoard poll here so wall timings
 * land in TrueNAS / Docker stdout (grep `[fb-obs]`), not only in Chromium.
 */
export async function POST(request: Request) {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const payload = parseBoardObsPayload(raw);
  if (!payload) {
    return NextResponse.json({ error: "Invalid board obs payload" }, { status: 400 });
  }
  ingestBoardObs(payload);
  return obsAck();
}
