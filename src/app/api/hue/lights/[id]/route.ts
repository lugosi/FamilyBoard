import { NextResponse } from "next/server";
import {
  clearCachedHueBridgeIp,
  formatHueError,
  HueError,
  hueBridgeFetch,
  isHueConfigured,
  isHueNetworkFailure,
  readCachedHueBridgeIp,
  readHueUsername,
  resolveHueBridgeIp,
} from "@/lib/hue";

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  if (!(await isHueConfigured())) {
    return NextResponse.json({ error: "Hue not configured" }, { status: 501 });
  }

  const username = await readHueUsername();
  if (!username) {
    return NextResponse.json({ error: "Hue not paired" }, { status: 501 });
  }

  let body: { on?: boolean };
  try {
    body = (await request.json()) as { on?: boolean };
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (typeof body.on !== "boolean") {
    return NextResponse.json({ error: "Provide { \"on\": true|false }" }, { status: 400 });
  }

  const putState = async (bridgeIp: string) => {
    const res = await hueBridgeFetch(bridgeIp, username, `/lights/${id}/state`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ on: body.on }),
    });
    if (!res.ok) {
      throw new HueError(
        "bridge_error",
        `Hue bridge at ${bridgeIp} returned ${res.status}`,
      );
    }
    return res.json();
  };

  try {
    let bridgeIp = await resolveHueBridgeIp();
    let data: unknown;
    try {
      data = await putState(bridgeIp);
    } catch (e) {
      if (!isHueNetworkFailure(e)) throw e;
      const cached = await readCachedHueBridgeIp();
      if (cached === bridgeIp) await clearCachedHueBridgeIp();
      bridgeIp = await resolveHueBridgeIp({ forceRediscover: true });
      data = await putState(bridgeIp);
    }
    return NextResponse.json({ ok: true, bridge: data, bridgeIp });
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
