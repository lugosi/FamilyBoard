/**
 * Nest heat automation driven by Who’s Home presence IPs.
 * Background tick auto-applies setpoints after the quiet period (no approval gate).
 */

import { getBackgroundGoogleRedirectUri } from "./app-url";
import { getNestProjectId, requireGoogleOAuthEnv } from "./google";
import {
  buildPresenceHeatStatus,
  deriveOccupancyBucket,
  normalizeOverridePauseMinutes,
  normalizeQuietPeriodMinutes,
  planPresenceHeatTick,
  withManualOverride,
  withSuccessfulApply,
  type PresenceHeatConfig,
  type PresenceHeatStatus,
} from "./nest-presence-heat-format";
import {
  readPresenceHeatStore,
  updatePresenceHeatStore,
  writePresenceHeatStore,
} from "./nest-presence-heat-store";
import {
  changeNestThermostat,
  fetchNestSdmState,
  getNestAccessToken,
} from "./nest-sdm";
import { listThermostats, resolveThermostat, ThermostatError } from "./nest-thermostat";
import { readPresenceState } from "./presence-store";

/** Env kill-switch: NEST_PRESENCE_HEAT_ENABLED=0 forces off even when Settings enabled. */
export function isNestPresenceHeatEnvAllowed(): boolean {
  const raw = process.env.NEST_PRESENCE_HEAT_ENABLED?.trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "off" || raw === "no") return false;
  return true;
}

export function isNestPresenceHeatEnvKillSwitch(): boolean {
  return !isNestPresenceHeatEnvAllowed();
}

export async function getPresenceHeatStatus(now = new Date()): Promise<PresenceHeatStatus> {
  const [{ config, runtime }, presence] = await Promise.all([
    readPresenceHeatStore(),
    readPresenceState(),
  ]);
  const bucket = deriveOccupancyBucket(presence.people, config.roles);
  return buildPresenceHeatStatus({
    config,
    runtime,
    bucket,
    envKillSwitch: isNestPresenceHeatEnvKillSwitch(),
    now,
  });
}

export type PresenceHeatPatch = {
  enabled?: boolean;
  quietPeriodMinutes?: number;
  overridePauseMinutes?: number;
  /** Start a manual override pause from now. */
  pause?: boolean;
  /** Clear override pause early. */
  clearOverride?: boolean;
};

export async function patchPresenceHeatConfig(
  patch: PresenceHeatPatch,
  now = new Date(),
): Promise<PresenceHeatStatus> {
  await updatePresenceHeatStore((prev) => {
    const config: PresenceHeatConfig = { ...prev.config };
    if (patch.enabled !== undefined) config.enabled = Boolean(patch.enabled);
    if (patch.quietPeriodMinutes !== undefined) {
      config.quietPeriodMinutes = normalizeQuietPeriodMinutes(patch.quietPeriodMinutes);
    }
    if (patch.overridePauseMinutes !== undefined) {
      config.overridePauseMinutes = normalizeOverridePauseMinutes(patch.overridePauseMinutes);
    }
    let runtime = { ...prev.runtime };
    if (patch.pause) {
      runtime = withManualOverride(runtime, now, config.overridePauseMinutes);
    }
    if (patch.clearOverride) {
      runtime = { ...runtime, overrideUntil: null, lastSkipReason: null };
    }
    return { config, runtime };
  });
  return getPresenceHeatStatus(now);
}

/** Board / agent / Nest app manual changes — pause automation for overridePauseMinutes. */
export async function noteManualNestHeatOverride(now = new Date()): Promise<void> {
  await updatePresenceHeatStore((prev) => ({
    config: prev.config,
    runtime: withManualOverride(prev.runtime, now, prev.config.overridePauseMinutes),
  }));
}

async function liveNestForTick(projectId: string): Promise<{
  mode: string | null;
  targetF: number | null;
  online: boolean;
  eco: boolean;
} | null> {
  try {
    requireGoogleOAuthEnv();
  } catch {
    return null;
  }
  try {
    const token = await getNestAccessToken(getBackgroundGoogleRedirectUri());
    const { devices, deviceList } = await fetchNestSdmState(token, projectId);
    if (!devices.ok) return null;
    const list = listThermostats(deviceList);
    if (list.length === 0) return null;
    const t = resolveThermostat(list, null);
    return {
      mode: t.mode,
      targetF: t.targetF,
      online: t.online,
      eco: t.eco,
    };
  } catch {
    return null;
  }
}

/**
 * One background iteration: derive bucket, honor quiet period / override, auto-apply Nest.
 */
export async function tickNestPresenceHeat(now = new Date()): Promise<{
  action: string;
  reason: string;
  bucket?: string;
  targetF?: number;
}> {
  const stored = await readPresenceHeatStore();
  const presence = await readPresenceState();
  const projectId = getNestProjectId();
  const liveNest = projectId ? await liveNestForTick(projectId) : null;

  const decision = planPresenceHeatTick({
    config: stored.config,
    runtime: stored.runtime,
    people: presence.people,
    now,
    envAllowed: isNestPresenceHeatEnvAllowed(),
    liveNest,
  });

  if (decision.action !== "apply") {
    await writePresenceHeatStore({
      config: stored.config,
      runtime: decision.runtime,
    });
    return {
      action: decision.action,
      reason: decision.reason,
      bucket: decision.bucket,
      targetF: decision.desiredTargetF,
    };
  }

  if (!projectId) {
    const runtime = {
      ...decision.runtime,
      lastSkipReason: "nest_not_configured",
      lastError: "Set GOOGLE_NEST_PROJECT_ID",
    };
    await writePresenceHeatStore({ config: stored.config, runtime });
    return { action: "skip", reason: "nest_not_configured", bucket: decision.bucket };
  }

  try {
    const token = await getNestAccessToken(getBackgroundGoogleRedirectUri());
    const result = await changeNestThermostat(token, projectId, null, {
      mode: "heat",
      targetF: decision.targetF,
    });
    const runtime = withSuccessfulApply(
      decision.runtime,
      decision.bucket,
      decision.targetF,
      now,
    );
    await writePresenceHeatStore({ config: stored.config, runtime });
    console.log(
      `[nest-presence-heat] applied ${decision.bucket} → ${decision.targetF}°F` +
        (result.unchanged ? " (unchanged)" : ""),
    );
    return {
      action: "apply",
      reason: decision.reason,
      bucket: decision.bucket,
      targetF: decision.targetF,
    };
  } catch (e) {
    const message =
      e instanceof ThermostatError
        ? e.message
        : e instanceof Error
          ? e.message
          : "Nest apply failed";
    const code = e instanceof ThermostatError ? e.code : "apply_failed";
    const runtime = {
      ...decision.runtime,
      lastSkipReason: code,
      lastError: message,
      lastTickAt: now.toISOString(),
    };
    await writePresenceHeatStore({ config: stored.config, runtime });
    console.warn(`[nest-presence-heat] apply failed: ${message}`);
    return {
      action: "skip",
      reason: code,
      bucket: decision.bucket,
      targetF: decision.targetF,
    };
  }
}

export function getNestPresenceHeatTickMs(): number {
  const n = Number(process.env.NEST_PRESENCE_HEAT_INTERVAL_MS);
  if (Number.isFinite(n) && n >= 15_000) return Math.floor(n);
  return 60_000;
}
