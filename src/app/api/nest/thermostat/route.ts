import { NextResponse } from "next/server";
import { getGoogleRedirectUri } from "@/lib/app-url";
import { getNestProjectId, requireGoogleOAuthEnv } from "@/lib/google";
import { noteManualNestHeatOverride } from "@/lib/nest-presence-heat";
import {
  NEST_API_VERSION,
  changeNestThermostat,
  getNestAccessToken,
  mapGoogleOAuthError,
} from "@/lib/nest-sdm";
import { ThermostatError, applyPlanToState } from "@/lib/nest-thermostat";

async function handle(request: Request) {
  try {
    requireGoogleOAuthEnv();
  } catch {
    return NextResponse.json(
      { error: "Google OAuth not configured", apiVersion: NEST_API_VERSION },
      { status: 501 },
    );
  }
  const projectId = getNestProjectId();
  if (!projectId) {
    return NextResponse.json(
      { error: "Set GOOGLE_NEST_PROJECT_ID", apiVersion: NEST_API_VERSION },
      { status: 501 },
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Expected a JSON body", apiVersion: NEST_API_VERSION },
      { status: 400 },
    );
  }
  const deviceId = typeof body.deviceId === "string" ? body.deviceId : null;

  try {
    const token = await getNestAccessToken(getGoogleRedirectUri(request));
    const result = await changeNestThermostat(token, projectId, deviceId, {
      mode: body.mode,
      targetF: body.targetF,
      heatF: body.heatF,
      coolF: body.coolF,
      unit: body.unit,
    });
    // Board/manual writes pause presence-heat automation (60m override).
    if (!result.unchanged) {
      void noteManualNestHeatOverride().catch(() => {});
    }
    return NextResponse.json({
      ok: true,
      unchanged: result.unchanged,
      thermostat: applyPlanToState(result.thermostat, result.plan),
      apiVersion: NEST_API_VERSION,
    });
  } catch (e) {
    if (e instanceof ThermostatError) {
      return NextResponse.json(
        { error: e.message, code: e.code, apiVersion: NEST_API_VERSION },
        { status: e.status },
      );
    }
    const message = mapGoogleOAuthError(e);
    const status = message.includes("not linked") || message.includes("invalid_grant") ? 401 : 500;
    return NextResponse.json({ error: message, apiVersion: NEST_API_VERSION }, { status });
  }
}

export const POST = handle;
export const PATCH = handle;
