import { NextResponse } from "next/server";
import { formatHueError, HueError, listHueAreas } from "@/lib/hue";

export async function GET() {
  try {
    const areas = await listHueAreas();
    return NextResponse.json({ areas });
  } catch (e) {
    const message = formatHueError(e);
    if (e instanceof HueError) {
      const status =
        e.code === "not_configured" ? 501 : e.code === "unauthorized" ? 401 : 502;
      return NextResponse.json(
        { error: message, code: e.code, hint: e.hint },
        { status },
      );
    }
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
