import { NextResponse } from "next/server";
import {
  getPresenceHeatStatus,
  patchPresenceHeatConfig,
} from "@/lib/nest-presence-heat";
import { NEST_API_VERSION } from "@/lib/nest-sdm";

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
      quietPeriodMinutes:
        body.quietPeriodMinutes !== undefined ? Number(body.quietPeriodMinutes) : undefined,
      overridePauseMinutes:
        body.overridePauseMinutes !== undefined
          ? Number(body.overridePauseMinutes)
          : undefined,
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
