import { NextResponse } from "next/server";
import {
  getPresenceHeatStatus,
  patchPresenceHeatConfig,
  type PresenceHeatPatch,
} from "@/lib/nest-presence-heat";
import { OCCUPANCY_BUCKETS, type OccupancyBucket } from "@/lib/nest-presence-heat-format";
import { NEST_API_VERSION } from "@/lib/nest-sdm";

function optionalNumber(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : undefined;
}

function parseRulesPatch(
  raw: unknown,
): PresenceHeatPatch["rules"] | undefined {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const out: NonNullable<PresenceHeatPatch["rules"]> = {};
  let any = false;
  for (const bucket of OCCUPANCY_BUCKETS) {
    const entry = (raw as Record<string, unknown>)[bucket];
    if (entry === undefined) continue;
    if (typeof entry === "number") {
      out[bucket] = entry;
      any = true;
      continue;
    }
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const targetF = optionalNumber((entry as { targetF?: unknown }).targetF);
      if (targetF !== undefined) {
        out[bucket as OccupancyBucket] = { targetF };
        any = true;
      }
    }
  }
  return any ? out : undefined;
}

export async function GET() {
  try {
    const status = await getPresenceHeatStatus();
    return NextResponse.json({ ...status, apiVersion: NEST_API_VERSION });
  } catch (e) {
    return NextResponse.json(
      {
        error: e instanceof Error ? e.message : "Failed to read presence heat status",
        apiVersion: NEST_API_VERSION,
      },
      { status: 500 },
    );
  }
}

export async function PATCH(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Expected a JSON body", apiVersion: NEST_API_VERSION },
      { status: 400 },
    );
  }
  try {
    const status = await patchPresenceHeatConfig({
      enabled: typeof body.enabled === "boolean" ? body.enabled : undefined,
      quietPeriodMinutes: optionalNumber(body.quietPeriodMinutes),
      overridePauseMinutes: optionalNumber(body.overridePauseMinutes),
      softMinF: optionalNumber(body.softMinF),
      softMaxF: optionalNumber(body.softMaxF),
      nightEnabled:
        typeof body.nightEnabled === "boolean" ? body.nightEnabled : undefined,
      nightStartHour: optionalNumber(body.nightStartHour),
      nightStartMinute: optionalNumber(body.nightStartMinute),
      nightEndHour: optionalNumber(body.nightEndHour),
      nightEndMinute: optionalNumber(body.nightEndMinute),
      nightHomeTargetF: optionalNumber(body.nightHomeTargetF),
      nightEmptyTargetF: optionalNumber(body.nightEmptyTargetF),
      rules: parseRulesPatch(body.rules),
      pause: body.pause === true,
      clearOverride: body.clearOverride === true,
    });
    return NextResponse.json({ ok: true, ...status, apiVersion: NEST_API_VERSION });
  } catch (e) {
    return NextResponse.json(
      {
        error: e instanceof Error ? e.message : "Failed to update presence heat",
        apiVersion: NEST_API_VERSION,
      },
      { status: 500 },
    );
  }
}
