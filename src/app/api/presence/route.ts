import { NextResponse } from "next/server";
import { fetchPresenceSnapshot, presenceConfigured } from "@/lib/presence";

export async function GET() {
  const [snapshot, configured] = await Promise.all([
    fetchPresenceSnapshot(),
    presenceConfigured(),
  ]);
  return NextResponse.json({ ...snapshot, configured });
}
