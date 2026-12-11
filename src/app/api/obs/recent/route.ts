import { NextRequest, NextResponse } from "next/server";
import { listObsBuffer } from "@/lib/obs-buffer";
import { requireObsExportAccess } from "@/lib/obs-export-auth";
import type { ObsExportChannel } from "@/lib/obs-export";

/**
 * Sign-In–gated recent `[fb-obs]` / `[fb-ux]` events from the ring buffer.
 * Always returns privacy-scrubbed rows (hashed actor, role+platform; no emails).
 */
export async function GET(request: NextRequest) {
  const auth = await requireObsExportAccess(request);
  if (!auth.ok) return auth.response;

  const url = request.nextUrl;
  const limitRaw = url.searchParams.get("limit");
  const channelRaw = (url.searchParams.get("channel") ?? "all").toLowerCase();
  const outcomeRaw = url.searchParams.get("outcome")?.toLowerCase() ?? undefined;

  const channel: ObsExportChannel | "all" =
    channelRaw === "obs" || channelRaw === "ux" ? channelRaw : "all";
  const outcome =
    outcomeRaw === "ok" ||
    outcomeRaw === "slow" ||
    outcomeRaw === "error" ||
    outcomeRaw === "skip"
      ? outcomeRaw
      : undefined;

  const { events, total, capacity } = await listObsBuffer({
    limit: limitRaw ? Number(limitRaw) : 40,
    channel,
    outcome,
  });

  return NextResponse.json({
    ok: true,
    scrubbed: true,
    capacity,
    total,
    count: events.length,
    channel,
    outcome: outcome ?? null,
    events,
  });
}
