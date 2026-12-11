import { NextResponse } from "next/server";
import {
  formatHueError,
  HueError,
  hueBridgeFetch,
  isHueConfigured,
  resolveHueBridgeIp,
  readHueUsername,
  clearCachedHueBridgeIp,
  readCachedHueBridgeIp,
  isHueNetworkFailure,
} from "@/lib/hue";
import { withRouteObs } from "@/lib/obs";

export async function GET() {
  return withRouteObs("hue.lights", async () => {
    if (!(await isHueConfigured())) {
      return NextResponse.json(
        {
          error:
            "Pair the Hue bridge on the board (optional HUE_BRIDGE_IP hint; IP is cached after discovery).",
        },
        { status: 501 },
      );
    }

    const username = await readHueUsername();
    if (!username) {
      return NextResponse.json({ error: "Hue not paired" }, { status: 501 });
    }

    const load = async (bridgeIp: string) => {
      const res = await hueBridgeFetch(bridgeIp, username, "/lights");
      if (!res.ok) {
        throw new HueError(
          "bridge_error",
          `Hue bridge at ${bridgeIp} returned ${res.status}`,
        );
      }
      const raw = (await res.json()) as unknown;
      if (Array.isArray(raw)) {
        const failed = raw.find(
          (r): r is { error: { type?: number; description?: string } } =>
            Boolean(r) && typeof r === "object" && "error" in r,
        );
        if (failed?.error.type === 1) {
          throw new HueError(
            "unauthorized",
            "Hue bridge rejected the username (unauthorized).",
            "Press the link button on the Hue bridge, then tap Pair bridge on the board within about 30 seconds.",
          );
        }
      }
      return raw as Record<
        string,
        {
          name?: string;
          state?: { on?: boolean; reachable?: boolean; bri?: number };
          type?: string;
        }
      >;
    };

    try {
      let bridgeIp = await resolveHueBridgeIp();
      let raw: Awaited<ReturnType<typeof load>>;
      try {
        raw = await load(bridgeIp);
      } catch (e) {
        if (!isHueNetworkFailure(e)) throw e;
        const cached = await readCachedHueBridgeIp();
        if (cached === bridgeIp) await clearCachedHueBridgeIp();
        bridgeIp = await resolveHueBridgeIp({ forceRediscover: true });
        raw = await load(bridgeIp);
      }

      const lights = Object.entries(raw).map(([id, v]) => ({
        id,
        name: v.name ?? `Light ${id}`,
        on: Boolean(v.state?.on),
        reachable: v.state?.reachable !== false,
        bri: v.state?.bri,
        type: v.type,
      }));

      return NextResponse.json({ lights, bridgeIp });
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
  });
}
