import { NextResponse } from "next/server";
import { formatHueError, HueError, rediscoverHueBridge } from "@/lib/hue";

/** Force bridge rediscovery and replace any stale cached IP. */
export async function POST() {
  try {
    const result = await rediscoverHueBridge();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const message = formatHueError(e);
    if (e instanceof HueError) {
      return NextResponse.json(
        {
          error: e.message,
          code: e.code,
          hint: e.hint,
        },
        { status: e.code === "not_configured" ? 501 : 502 },
      );
    }
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
