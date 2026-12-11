import { NextResponse } from "next/server";
import { formatHueError, HueError, pairHueBridge } from "@/lib/hue";

export async function POST() {
  try {
    const result = await pairHueBridge();
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const message = formatHueError(e);
    if (e instanceof HueError) {
      const status =
        e.code === "unauthorized" ? 400 : e.code === "not_configured" ? 501 : 502;
      return NextResponse.json(
        {
          error: e.message,
          code: e.code,
          hint: e.hint,
        },
        { status },
      );
    }
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
