import { NextResponse } from "next/server";
import {
  controlHueArea,
  getHueBridgeIp,
  listHueAreas,
  readHueUsername,
} from "@/lib/hue";
import { buildHueActionPlan } from "@/lib/hue-action";

export async function PATCH(
  request: Request,
  ctx: { params: Promise<{ id: string }> },
) {
  const { id } = await ctx.params;
  const bridgeIp = getHueBridgeIp();
  const username = await readHueUsername();
  if (!bridgeIp || !username) {
    return NextResponse.json({ error: "Hue not configured" }, { status: 501 });
  }

  let body: { on?: boolean; theme?: string; brightness?: unknown };
  try {
    body = (await request.json()) as { on?: boolean; theme?: string; brightness?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  const theme = (typeof body.theme === "string" ? body.theme : "").trim().toLowerCase();
  try {
    buildHueActionPlan({ on: body.on, theme, brightness: body.brightness });
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Invalid Hue request" },
      { status: 400 },
    );
  }

  try {
    const areas = await listHueAreas();
    const area = areas.find((a) => a.id === id);
    if (!area) {
      return NextResponse.json({ error: "Unknown Hue area" }, { status: 404 });
    }
    const result = await controlHueArea({
      area: area.name,
      on: body.on,
      theme: theme || undefined,
      brightness: body.brightness,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    const message = e instanceof Error ? e.message : "hue_error";
    return NextResponse.json({ error: message }, { status: 502 });
  }
}
