/**
 * Nest heat automation driven by Who’s Home presence IPs.
 * Background tick auto-applies setpoints after the quiet period (no approval gate).
 */

import { getBackgroundGoogleRedirectUri } from "./app-url";
import { getNestProjectId, requireGoogleOAuthEnv } from "./google";
import {
  OCCUPANCY_BUCKETS,
  OVERRIDE_MISMATCH_STREAK_REQUIRED,
  buildPresenceHeatStatus,
  clampSoftTargetF,
  normalizeOverridePauseMinutes,
  normalizeQuietPeriodMinutes,
  normalizeSoftBand,
  planPresenceHeatTick,
  withManualOverride,
  withSuccessfulApply,
  type OccupancyBucket,
  type PresenceHeatConfig,
  type PresenceHeatRule,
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
  return buildPresenceHeatStatus({
    config,
    runtime,
    people: presence.people,
    envKillSwitch: isNestPresenceHeatEnvKillSwitch(),
    now,
  });
}

export type PresenceHeatPatch = {
  enabled?: boolean;
  quietPeriodMinutes?: number;
  overridePauseMinutes?: number;
  softMinF?: number;
  softMaxF?: number;
  nightEnabled?: boolean;
  nightStartHour?: number;
  nightStartMinute?: number;
  nightEndHour?: number;
  nightEndMinute?: number;
  nightHomeTargetF?: number;
  nightEmptyTargetF?: number;
  /** Partial daytime occupancy → HEAT target map. */
  rules?: Partial<Record<OccupancyBucket, { targetF?: number } | number>>;
  /** Start a manual override pause from now. */
  pause?: boolean;
  /** Clear override pause early. */
  clearOverride?: boolean;
};

function clampClockHour(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return ((Math.round(raw) % 24) + 24) % 24;
}

function clampClockMinute(raw: number): number {
  if (!Number.isFinite(raw)) return 0;
  return Math.min(59, Math.max(0, Math.round(raw)));
}

function applyRulePatch(
  prev: PresenceHeatRule,
  patch: { targetF?: number } | number | undefined,
  softMinF: number,
  softMaxF: number,
): PresenceHeatRule {
  if (patch === undefined) return prev;
  const targetRaw = typeof patch === "number" ? patch : patch.targetF;
  if (typeof targetRaw !== "number" || !Number.isFinite(targetRaw)) return prev;
  return {
    mode: "HEAT",
    targetF: clampSoftTargetF(targetRaw, softMinF, softMaxF),
  };
}

export async function patchPresenceHeatConfig(
  patch: PresenceHeatPatch,
  now = new Date(),
): Promise<PresenceHeatStatus> {
  await updatePresenceHeatStore((prev) => {
    const config: PresenceHeatConfig = {
      ...prev.config,
      rules: { ...prev.config.rules },
    };
    if (patch.enabled !== undefined) config.enabled = Boolean(patch.enabled);
    if (patch.quietPeriodMinutes !== undefined) {
      config.quietPeriodMinutes = normalizeQuietPeriodMinutes(patch.quietPeriodMinutes);
    }
    if (patch.overridePauseMinutes !== undefined) {
      config.overridePauseMinutes = normalizeOverridePauseMinutes(patch.overridePauseMinutes);
    }
    if (patch.softMinF !== undefined || patch.softMaxF !== undefined) {
      const band = normalizeSoftBand(
        patch.softMinF ?? config.softMinF,
        patch.softMaxF ?? config.softMaxF,
      );
      config.softMinF = band.softMinF;
      config.softMaxF = band.softMaxF;
    }
    if (patch.nightEnabled !== undefined) config.nightEnabled = Boolean(patch.nightEnabled);
    if (patch.nightStartHour !== undefined) {
      config.nightStartHour = clampClockHour(Number(patch.nightStartHour));
    }
    if (patch.nightStartMinute !== undefined) {
      config.nightStartMinute = clampClockMinute(Number(patch.nightStartMinute));
    }
    if (patch.nightEndHour !== undefined) {
      config.nightEndHour = clampClockHour(Number(patch.nightEndHour));
    }
    if (patch.nightEndMinute !== undefined) {
      config.nightEndMinute = clampClockMinute(Number(patch.nightEndMinute));
    }
    if (patch.nightHomeTargetF !== undefined) {
      config.nightHomeTargetF = clampSoftTargetF(
        Number(patch.nightHomeTargetF),
        config.softMinF,
        config.softMaxF,
      );
    }
    if (patch.nightEmptyTargetF !== undefined) {
      config.nightEmptyTargetF = clampSoftTargetF(
        Number(patch.nightEmptyTargetF),
        config.softMinF,
        config.softMaxF,
      );
    }
    if (patch.rules && typeof patch.rules === "object") {
      for (const bucket of OCCUPANCY_BUCKETS) {
        if (patch.rules[bucket] === undefined) continue;
        config.rules[bucket] = applyRulePatch(
          config.rules[bucket],
          patch.rules[bucket],
          config.softMinF,
          config.softMaxF,
        );
      }
    }
    // Re-clamp night + day targets if the soft band moved.
    config.nightHomeTargetF = clampSoftTargetF(
      config.nightHomeTargetF,
      config.softMinF,
      config.softMaxF,
    );
    config.nightEmptyTargetF = clampSoftTargetF(
      config.nightEmptyTargetF,
      config.softMinF,
      config.softMaxF,
    );
    for (const bucket of OCCUPANCY_BUCKETS) {
      config.rules[bucket] = {
        mode: "HEAT",
        targetF: clampSoftTargetF(
          config.rules[bucket].targetF,
          config.softMinF,
          config.softMaxF,
        ),
      };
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
  heatF: number | null;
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
      heatF: t.heatF,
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
    if (decision.reason === "manual_override_detected") {
      console.warn(
        `[nest-presence-heat] manual override paused · ${decision.runtime.lastError ?? "live Nest ≠ lastApplied"}`,
      );
    } else if (
      decision.runtime.overrideMismatchStreak > 0 &&
      decision.runtime.overrideMismatchStreak < OVERRIDE_MISMATCH_STREAK_REQUIRED
    ) {
      console.log(
        `[nest-presence-heat] ${decision.runtime.lastError ?? `mismatch streak ${decision.runtime.overrideMismatchStreak}`}`,
      );
    }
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
      decision.intent,
      decision.targetF,
      now,
    );
    await writePresenceHeatStore({ config: stored.config, runtime });
    console.log(
      `[nest-presence-heat] applied ${decision.intent} → ${decision.targetF}°F` +
        (result.unchanged ? " (unchanged)" : ""),
    );
    return {
      action: "apply",
      reason: decision.reason,
      bucket: decision.intent,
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
