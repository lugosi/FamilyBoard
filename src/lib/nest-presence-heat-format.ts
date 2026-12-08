/**
 * Pure Nest presence-heat planner (no I/O) — occupancy buckets, quiet period,
 * soft clamps, and override pause. Unit-tested via node --test.
 */

/** Final path segment without `.md` (mirrors presence-format; kept local for node --test). */
function presencePersonSlug(personPath: string): string {
  const lower = personPath.trim().toLowerCase().replace(/\\/g, "/");
  const slash = lower.lastIndexOf("/");
  const rest = slash >= 0 ? lower.slice(slash + 1) : lower;
  return rest.replace(/\.md$/i, "");
}

export const OCCUPANCY_BUCKETS = [
  "at_least_one_kid",
  "both_parents",
  "just_hugo",
  "just_caroline",
  "nobody_home",
] as const;

export type OccupancyBucket = (typeof OCCUPANCY_BUCKETS)[number];

export const PRESENCE_HEAT_ROLES = ["parent_hugo", "parent_caroline", "kid"] as const;
export type PresenceHeatRole = (typeof PRESENCE_HEAT_ROLES)[number];

export const DEFAULT_QUIET_PERIOD_MINUTES = 15;
export const MIN_QUIET_PERIOD_MINUTES = 15;
export const MAX_QUIET_PERIOD_MINUTES = 20;
export const DEFAULT_OVERRIDE_PAUSE_MINUTES = 60;
export const DEFAULT_SOFT_MIN_F = 55;
export const DEFAULT_SOFT_MAX_F = 72;
/** Ignore ±1°F drift when deciding the Nest was changed by a human. */
export const OVERRIDE_TARGET_EPSILON_F = 1;
/**
 * After our own SetHeat, SDM can keep reporting the previous setpoint for a bit.
 * Skip live-vs-lastApplied override detection during this settle window so lag
 * does not look like a manual change (and start a 60m pause).
 */
export const OVERRIDE_APPLY_SETTLE_MS = 5 * 60_000;
/**
 * Require this many consecutive out-of-settle mismatch ticks before starting
 * a manual override. Filters longer SDM lag / one-off trait noise after settle.
 * At the default 60s tick this is ~3 minutes of sustained mismatch.
 */
export const OVERRIDE_MISMATCH_STREAK_REQUIRED = 3;

/** Night window is always Pacific wall-clock (family home zone). */
export const PRESENCE_HEAT_TIME_ZONE = "America/Los_Angeles";
/** Inclusive start — Master: 10:30pm Pacific. */
export const DEFAULT_NIGHT_START_HOUR = 22;
export const DEFAULT_NIGHT_START_MINUTE = 30;
/** Exclusive end — Master: 6:30am Pacific (morning end; not 6:30pm). */
export const DEFAULT_NIGHT_END_HOUR = 6;
export const DEFAULT_NIGHT_END_MINUTE = 30;
/** Night + anyone home (Master: ~64°). Not the daytime per-person table. */
export const DEFAULT_NIGHT_HOME_TARGET_F = 64;
/** Night + empty house (Master: ~58–60°; pick 60 within soft 55–72). */
export const DEFAULT_NIGHT_EMPTY_TARGET_F = 60;

export type PresenceHeatRule = {
  mode: "HEAT";
  targetF: number;
};

export const DEFAULT_HEAT_RULES: Record<OccupancyBucket, PresenceHeatRule> = {
  nobody_home: { mode: "HEAT", targetF: 62 },
  just_hugo: { mode: "HEAT", targetF: 66 },
  just_caroline: { mode: "HEAT", targetF: 68 },
  both_parents: { mode: "HEAT", targetF: 67 },
  at_least_one_kid: { mode: "HEAT", targetF: 70 },
};

/** Quiet-period / apply intent: daytime occupancy bucket, or night home/empty. */
export type PresenceHeatIntent = OccupancyBucket | "night_home" | "night_empty";

export const NIGHT_INTENTS = ["night_home", "night_empty"] as const;

export type PresenceHeatPerson = {
  personPath: string;
  home: boolean;
  name?: string | null;
};

export type PresenceHeatConfig = {
  enabled: boolean;
  quietPeriodMinutes: number;
  overridePauseMinutes: number;
  softMinF: number;
  softMaxF: number;
  /** When true (default), night window overrides occupancy setpoints. */
  nightEnabled: boolean;
  /** Pacific start hour 0–23 (default 22 = 10pm). */
  nightStartHour: number;
  /** Pacific start minute 0–59 (default 30 → 10:30pm). */
  nightStartMinute: number;
  /** Pacific end hour 0–23 (default 6 = 6am). */
  nightEndHour: number;
  /** Pacific end minute 0–59 (default 30 → 6:30am). Exclusive end. */
  nightEndMinute: number;
  /** Night setpoint when anyone mapped is home. */
  nightHomeTargetF: number;
  /** Night setpoint when house is empty. */
  nightEmptyTargetF: number;
  /** personPath → role; missing keys use defaultRoleForPersonPath. */
  roles: Record<string, PresenceHeatRole>;
  rules: Record<OccupancyBucket, PresenceHeatRule>;
};

export type PresenceHeatRuntime = {
  /** Pending quiet-period intent (day bucket or night_home / night_empty). */
  pendingIntent: PresenceHeatIntent | null;
  pendingSince: string | null;
  lastAppliedIntent: PresenceHeatIntent | null;
  lastAppliedAt: string | null;
  lastAppliedMode: "HEAT" | null;
  lastAppliedTargetF: number | null;
  /** ISO until which automation stays paused after a manual Nest/board/agent change. */
  overrideUntil: string | null;
  /**
   * Consecutive ticks where live Nest differed from lastApplied outside settle.
   * Override only starts at OVERRIDE_MISMATCH_STREAK_REQUIRED.
   */
  overrideMismatchStreak: number;
  lastSkipReason: string | null;
  lastError: string | null;
  lastTickAt: string | null;
};

export type PresenceHeatStatus = {
  enabled: boolean;
  envKillSwitch: boolean;
  active: boolean;
  bucket: OccupancyBucket;
  nightActive: boolean;
  desiredSource: PresenceHeatIntent;
  pendingIntent: PresenceHeatIntent | null;
  quietRemainingMs: number;
  overrideActive: boolean;
  overrideUntil: string | null;
  lastAppliedIntent: PresenceHeatIntent | null;
  lastAppliedAt: string | null;
  lastAppliedTargetF: number | null;
  desiredTargetF: number;
  lastSkipReason: string | null;
  lastError: string | null;
  quietPeriodMinutes: number;
  overridePauseMinutes: number;
  softMinF: number;
  softMaxF: number;
  nightEnabled: boolean;
  nightStartHour: number;
  nightStartMinute: number;
  nightEndHour: number;
  nightEndMinute: number;
  nightHomeTargetF: number;
  nightEmptyTargetF: number;
  /** Daytime occupancy → HEAT targets (soft-clamped). */
  rules: Record<OccupancyBucket, PresenceHeatRule>;
};

export type PresenceHeatTickDecision =
  | {
      action: "noop";
      reason: string;
      bucket: OccupancyBucket;
      intent: PresenceHeatIntent;
      desiredTargetF: number;
      runtime: PresenceHeatRuntime;
    }
  | {
      action: "wait";
      reason: string;
      bucket: OccupancyBucket;
      intent: PresenceHeatIntent;
      desiredTargetF: number;
      quietRemainingMs: number;
      runtime: PresenceHeatRuntime;
    }
  | {
      action: "apply";
      reason: string;
      bucket: OccupancyBucket;
      intent: PresenceHeatIntent;
      mode: "HEAT";
      targetF: number;
      runtime: PresenceHeatRuntime;
    }
  | {
      action: "skip";
      reason: string;
      bucket: OccupancyBucket;
      intent: PresenceHeatIntent;
      desiredTargetF: number;
      runtime: PresenceHeatRuntime;
    };

export function emptyPresenceHeatRuntime(): PresenceHeatRuntime {
  return {
    pendingIntent: null,
    pendingSince: null,
    lastAppliedIntent: null,
    lastAppliedAt: null,
    lastAppliedMode: null,
    lastAppliedTargetF: null,
    overrideUntil: null,
    overrideMismatchStreak: 0,
    lastSkipReason: null,
    lastError: null,
    lastTickAt: null,
  };
}

export function defaultPresenceHeatConfig(): PresenceHeatConfig {
  return {
    enabled: false,
    quietPeriodMinutes: DEFAULT_QUIET_PERIOD_MINUTES,
    overridePauseMinutes: DEFAULT_OVERRIDE_PAUSE_MINUTES,
    softMinF: DEFAULT_SOFT_MIN_F,
    softMaxF: DEFAULT_SOFT_MAX_F,
    nightEnabled: true,
    nightStartHour: DEFAULT_NIGHT_START_HOUR,
    nightStartMinute: DEFAULT_NIGHT_START_MINUTE,
    nightEndHour: DEFAULT_NIGHT_END_HOUR,
    nightEndMinute: DEFAULT_NIGHT_END_MINUTE,
    nightHomeTargetF: DEFAULT_NIGHT_HOME_TARGET_F,
    nightEmptyTargetF: DEFAULT_NIGHT_EMPTY_TARGET_F,
    roles: {},
    rules: { ...DEFAULT_HEAT_RULES },
  };
}

/** Hugo / Caroline by slug; everyone else is a kid. */
export function defaultRoleForPersonPath(personPath: string): PresenceHeatRole {
  const slug = presencePersonSlug(personPath);
  if (slug === "hugo") return "parent_hugo";
  if (slug === "caroline" || slug === "caro") return "parent_caroline";
  return "kid";
}

export function resolvePresenceHeatRole(
  personPath: string,
  roles: Record<string, PresenceHeatRole>,
): PresenceHeatRole {
  const path = personPath.trim().replace(/^\/+/, "");
  const lower = path.toLowerCase();
  const slug = presencePersonSlug(path);
  const candidates = [
    lower,
    `members/${slug}`,
    `local/${slug}`,
    `people/${slug}.md`,
  ];
  for (const key of candidates) {
    const hit = roles[key] ?? roles[key.toLowerCase()];
    if (hit && PRESENCE_HEAT_ROLES.includes(hit)) return hit;
  }
  for (const [k, v] of Object.entries(roles)) {
    if (k.toLowerCase() === lower && PRESENCE_HEAT_ROLES.includes(v)) return v;
  }
  return defaultRoleForPersonPath(path);
}

/**
 * Kid-home wins. Then both parents, then solo Hugo / Caroline, else nobody.
 */
export function deriveOccupancyBucket(
  people: PresenceHeatPerson[],
  roles: Record<string, PresenceHeatRole> = {},
): OccupancyBucket {
  let hugoHome = false;
  let carolineHome = false;
  let kidHome = false;

  for (const p of people) {
    if (!p.home) continue;
    const role = resolvePresenceHeatRole(p.personPath, roles);
    if (role === "parent_hugo") hugoHome = true;
    else if (role === "parent_caroline") carolineHome = true;
    else kidHome = true;
  }

  if (kidHome) return "at_least_one_kid";
  if (hugoHome && carolineHome) return "both_parents";
  if (hugoHome) return "just_hugo";
  if (carolineHome) return "just_caroline";
  return "nobody_home";
}

export function clampSoftTargetF(
  targetF: number,
  softMinF: number = DEFAULT_SOFT_MIN_F,
  softMaxF: number = DEFAULT_SOFT_MAX_F,
): number {
  const min = Math.min(softMinF, softMaxF);
  const max = Math.max(softMinF, softMaxF);
  const n = Math.round(targetF);
  if (n < min) return min;
  if (n > max) return max;
  return n;
}

export function ruleTargetF(
  bucket: OccupancyBucket,
  config: Pick<PresenceHeatConfig, "rules" | "softMinF" | "softMaxF">,
): number {
  const rule = config.rules[bucket] ?? DEFAULT_HEAT_RULES[bucket];
  return clampSoftTargetF(rule.targetF, config.softMinF, config.softMaxF);
}

/** Pacific wall-clock hour/minute for night window checks. */
export function pacificHourMinute(
  now: Date,
  timeZone: string = PRESENCE_HEAT_TIME_ZONE,
): { hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "numeric",
    hourCycle: "h23",
  }).formatToParts(now);
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? NaN);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? NaN);
  return {
    hour: Number.isFinite(hour) ? hour : now.getUTCHours(),
    minute: Number.isFinite(minute) ? minute : now.getUTCMinutes(),
  };
}

function clampHour(h: number): number {
  return ((Math.round(h) % 24) + 24) % 24;
}

function clampMinute(m: number): number {
  if (!Number.isFinite(m)) return 0;
  return Math.min(59, Math.max(0, Math.round(m)));
}

/** Minutes from midnight in a zone (0–1439). */
export function pacificMinutesOfDay(
  now: Date,
  timeZone: string = PRESENCE_HEAT_TIME_ZONE,
): number {
  const { hour, minute } = pacificHourMinute(now, timeZone);
  return hour * 60 + minute;
}

/**
 * Night window in Pacific wall-clock with minute precision.
 * Default wrap: 22:30 → 06:30 means minuteOfDay >= 22:30 OR < 06:30.
 * End is exclusive. Same-day windows use [start, end).
 */
export function isInNightWindow(
  now: Date,
  startHour: number,
  endHour: number,
  startMinute: number = 0,
  endMinute: number = 0,
  timeZone: string = PRESENCE_HEAT_TIME_ZONE,
): boolean {
  const start = clampHour(startHour) * 60 + clampMinute(startMinute);
  const end = clampHour(endHour) * 60 + clampMinute(endMinute);
  if (start === end) return false;
  const tod = pacificMinutesOfDay(now, timeZone);
  if (start < end) return tod >= start && tod < end;
  return tod >= start || tod < end;
}

/** True when any mapped presence person is home (night does not use daytime bucket table). */
export function anyoneHome(people: PresenceHeatPerson[]): boolean {
  return people.some((p) => p.home);
}

/**
 * Desired setpoint + intent. Night window (when enabled) **overrides**
 * daytime occupancy buckets with a binary home/empty night setpoint.
 * Quiet period / manual override / Eco still gate applies.
 */
export function resolveDesiredHeat(
  config: PresenceHeatConfig,
  people: PresenceHeatPerson[],
  now: Date,
): { bucket: OccupancyBucket; intent: PresenceHeatIntent; targetF: number; nightActive: boolean } {
  const bucket = deriveOccupancyBucket(people, config.roles);
  const nightActive =
    config.nightEnabled &&
    isInNightWindow(
      now,
      config.nightStartHour,
      config.nightEndHour,
      config.nightStartMinute,
      config.nightEndMinute,
    );
  if (nightActive) {
    const home = anyoneHome(people);
    const intent: PresenceHeatIntent = home ? "night_home" : "night_empty";
    const raw = home ? config.nightHomeTargetF : config.nightEmptyTargetF;
    return {
      bucket,
      intent,
      targetF: clampSoftTargetF(raw, config.softMinF, config.softMaxF),
      nightActive: true,
    };
  }
  return {
    bucket,
    intent: bucket,
    targetF: ruleTargetF(bucket, config),
    nightActive: false,
  };
}

export function isOverrideActive(
  runtime: Pick<PresenceHeatRuntime, "overrideUntil">,
  now: Date,
): boolean {
  if (!runtime.overrideUntil) return false;
  const until = Date.parse(runtime.overrideUntil);
  return Number.isFinite(until) && until > now.getTime();
}

export function quietRemainingMs(
  runtime: Pick<PresenceHeatRuntime, "pendingIntent" | "pendingSince">,
  intent: PresenceHeatIntent,
  quietPeriodMinutes: number,
  now: Date,
): number {
  if (runtime.pendingIntent !== intent || !runtime.pendingSince) {
    return quietPeriodMinutes * 60_000;
  }
  const since = Date.parse(runtime.pendingSince);
  if (!Number.isFinite(since)) return quietPeriodMinutes * 60_000;
  const elapsed = now.getTime() - since;
  const need = quietPeriodMinutes * 60_000;
  return Math.max(0, need - elapsed);
}

export type LiveNestForOverride = {
  mode: string | null;
  targetF: number | null;
  /** Heat floor — used when mode is HEATCOOL (targetF is null in range mode). */
  heatF?: number | null;
  online?: boolean;
  eco?: boolean;
};

/** Normalize SDM mode strings the same way as nestLooksManuallyChanged. */
export function normalizeLiveNestMode(mode: string | null | undefined): string {
  return (mode ?? "").trim().toUpperCase().replace(/[\s_-]+/g, "");
}

/**
 * Effective heat setpoint for override compares: HEAT uses targetF;
 * HEATCOOL uses heatF floor. null when unknown / not a heat-bearing mode.
 */
export function effectiveLiveHeatF(live: LiveNestForOverride): number | null {
  const mode = normalizeLiveNestMode(live.mode);
  if (mode === "HEAT" || mode === "") {
    return typeof live.targetF === "number" && Number.isFinite(live.targetF)
      ? Math.round(live.targetF)
      : null;
  }
  if (mode === "HEATCOOL") {
    return typeof live.heatF === "number" && Number.isFinite(live.heatF)
      ? Math.round(live.heatF)
      : null;
  }
  return null;
}

/**
 * True when live Nest heat looks like a human (or Nest app/schedule) change
 * away from the last automation apply.
 *
 * - COOL / OFF → always manual (left heat automation).
 * - HEAT → compare single targetF.
 * - HEATCOOL → compare heat floor only (benign range/churn with the same heat
 *   setpoint is not an override; a different heat floor is).
 * - Missing setpoint traits → not enough evidence (avoid status-poll false positives).
 */
export function nestLooksManuallyChanged(
  live: LiveNestForOverride,
  lastApplied: { mode: "HEAT" | null; targetF: number | null },
): boolean {
  if (lastApplied.targetF == null || lastApplied.mode == null) return false;
  const mode = normalizeLiveNestMode(live.mode);
  if (mode === "COOL" || mode === "OFF") return true;
  if (mode && mode !== "HEAT" && mode !== "HEATCOOL" && mode !== "") {
    // Unknown mode string — treat as departure from HEAT automation.
    return true;
  }

  const liveHeat = effectiveLiveHeatF(live);
  if (liveHeat == null) return false;
  return Math.abs(liveHeat - lastApplied.targetF) > OVERRIDE_TARGET_EPSILON_F;
}

/** True for a short window after automation wrote Nest (SDM read lag). */
export function isWithinApplySettleWindow(
  runtime: Pick<PresenceHeatRuntime, "lastAppliedAt">,
  now: Date,
  settleMs: number = OVERRIDE_APPLY_SETTLE_MS,
): boolean {
  if (!runtime.lastAppliedAt) return false;
  const applied = Date.parse(runtime.lastAppliedAt);
  if (!Number.isFinite(applied)) return false;
  return now.getTime() - applied < settleMs;
}

/**
 * Adopt Nest's echoed setpoint into lastApplied when it is within epsilon of
 * what we commanded (C↔F snap). Prevents a permanent ±2°F echo from looking
 * like a human change after settle.
 */
export function adoptLiveEchoIfClose(
  runtime: PresenceHeatRuntime,
  live: LiveNestForOverride,
): PresenceHeatRuntime {
  if (runtime.lastAppliedTargetF == null || runtime.lastAppliedMode == null) {
    return runtime;
  }
  const liveHeat = effectiveLiveHeatF(live);
  if (liveHeat == null) return runtime;
  if (Math.abs(liveHeat - runtime.lastAppliedTargetF) > OVERRIDE_TARGET_EPSILON_F) {
    return runtime;
  }
  if (liveHeat === runtime.lastAppliedTargetF) return runtime;
  return { ...runtime, lastAppliedTargetF: liveHeat };
}

/**
 * After a confirmed external Nest change: pause automation and *acknowledge*
 * the live setpoint so the same mismatch cannot re-arm a new 60m pause when
 * the current one expires (Nest schedule / human dial / sticky SDM echo).
 */
export function withConfirmedManualOverride(
  runtime: PresenceHeatRuntime,
  live: LiveNestForOverride,
  now: Date,
  overridePauseMinutes: number = DEFAULT_OVERRIDE_PAUSE_MINUTES,
): PresenceHeatRuntime {
  const until = new Date(now.getTime() + overridePauseMinutes * 60_000).toISOString();
  const mode = normalizeLiveNestMode(live.mode);
  const liveHeat = effectiveLiveHeatF(live);
  const detail =
    mode === "COOL" || mode === "OFF"
      ? `live Nest ${mode || "?"} (left HEAT); was ${runtime.lastAppliedTargetF}°F`
      : `live Nest ${mode || "?"} ${liveHeat ?? "?"}°F vs lastApplied ${runtime.lastAppliedTargetF}°F`;

  const next: PresenceHeatRuntime = {
    ...runtime,
    overrideUntil: until,
    pendingIntent: null,
    pendingSince: null,
    overrideMismatchStreak: 0,
    lastSkipReason: "manual_override",
    lastError: detail,
  };

  if (mode === "COOL" || mode === "OFF") {
    // Left heat — forget the prior apply so we re-apply after the pause.
    return {
      ...next,
      lastAppliedIntent: null,
      lastAppliedMode: null,
      lastAppliedTargetF: null,
      lastAppliedAt: null,
    };
  }

  if (liveHeat != null) {
    // Acknowledge the external heat setpoint so nestLooksManuallyChanged
    // stops firing on the same sticky value after overrideUntil expires.
    // Desired ≠ lastAppliedTargetF then drives quiet → re-apply.
    return {
      ...next,
      lastAppliedTargetF: liveHeat,
      lastAppliedMode: "HEAT",
    };
  }

  return next;
}

export function withManualOverride(
  runtime: PresenceHeatRuntime,
  now: Date,
  overridePauseMinutes: number = DEFAULT_OVERRIDE_PAUSE_MINUTES,
): PresenceHeatRuntime {
  // Board/agent explicit pause — no live Nest to acknowledge.
  const until = new Date(now.getTime() + overridePauseMinutes * 60_000).toISOString();
  return {
    ...runtime,
    overrideUntil: until,
    pendingIntent: null,
    pendingSince: null,
    overrideMismatchStreak: 0,
    lastSkipReason: "manual_override",
  };
}

/** Human-readable override compare for logs / lastError. */
export function formatOverrideMismatch(
  live: LiveNestForOverride,
  lastApplied: { mode: "HEAT" | null; targetF: number | null },
  streak: number,
): string {
  const mode = normalizeLiveNestMode(live.mode) || "?";
  const liveHeat = effectiveLiveHeatF(live);
  return (
    `override candidate streak=${streak}/${OVERRIDE_MISMATCH_STREAK_REQUIRED} ` +
    `live=${mode}${liveHeat != null ? ` ${liveHeat}°F` : ""} ` +
    `lastApplied=${lastApplied.mode ?? "?"} ${lastApplied.targetF ?? "?"}°F`
  );
}

export type PlanPresenceHeatTickInput = {
  config: PresenceHeatConfig;
  runtime: PresenceHeatRuntime;
  people: PresenceHeatPerson[];
  now: Date;
  /** When false (env kill-switch), never apply. */
  envAllowed: boolean;
  /** Live Nest reading for override detection; omit to skip that check. */
  liveNest?: LiveNestForOverride | null;
};

/**
 * Advance quiet-period / override state and decide whether to auto-apply.
 * Does not perform I/O — caller applies Nest when action === "apply".
 */
export function planPresenceHeatTick(input: PlanPresenceHeatTickInput): PresenceHeatTickDecision {
  const { config, people, now, envAllowed } = input;
  let runtime: PresenceHeatRuntime = {
    ...input.runtime,
    lastTickAt: now.toISOString(),
  };
  const desired = resolveDesiredHeat(config, people, now);
  const { bucket, intent, targetF: desiredTargetF } = desired;

  if (!envAllowed) {
    runtime = {
      ...runtime,
      lastSkipReason: "env_kill_switch",
      pendingIntent: null,
      pendingSince: null,
    };
    return {
      action: "skip",
      reason: "env_kill_switch",
      bucket,
      intent,
      desiredTargetF,
      runtime,
    };
  }

  if (!config.enabled) {
    runtime = {
      ...runtime,
      lastSkipReason: "disabled",
      pendingIntent: null,
      pendingSince: null,
    };
    return {
      action: "skip",
      reason: "disabled",
      bucket,
      intent,
      desiredTargetF,
      runtime,
    };
  }

  // Honor an in-flight pause without re-arming the timer every tick. Sticky
  // live-vs-lastApplied mismatch (SDM lag, Nest schedule, Eco setpoint) used
  // to call withManualOverride repeatedly and never let the 60m window end.
  if (isOverrideActive(runtime, now)) {
    runtime = { ...runtime, lastSkipReason: "override_active" };
    return {
      action: "skip",
      reason: "override_active",
      bucket,
      intent,
      desiredTargetF,
      runtime,
    };
  }

  // Clear expired override stamp.
  if (runtime.overrideUntil && !isOverrideActive(runtime, now)) {
    runtime = { ...runtime, overrideUntil: null };
  }

  // Eco / offline before override detection — Eco heat setpoints and trait
  // churn must not look like a manual comfort-setpoint change.
  if (input.liveNest?.eco) {
    runtime = {
      ...runtime,
      overrideMismatchStreak: 0,
      lastSkipReason: "eco_mode",
    };
    return {
      action: "skip",
      reason: "eco_mode",
      bucket,
      intent,
      desiredTargetF,
      runtime,
    };
  }

  if (input.liveNest && input.liveNest.online === false) {
    runtime = {
      ...runtime,
      overrideMismatchStreak: 0,
      lastSkipReason: "offline",
    };
    return {
      action: "skip",
      reason: "offline",
      bucket,
      intent,
      desiredTargetF,
      runtime,
    };
  }

  if (input.liveNest) {
    // Absorb Nest's C↔F snap into lastApplied while close (incl. during settle).
    runtime = adoptLiveEchoIfClose(runtime, input.liveNest);

    const lastApplied = {
      mode: runtime.lastAppliedMode,
      targetF: runtime.lastAppliedTargetF,
    };
    const settling = isWithinApplySettleWindow(runtime, now);
    const mismatched = nestLooksManuallyChanged(input.liveNest, lastApplied);

    if (settling || !mismatched) {
      // Our write still settling, or Nest matches — clear any partial streak.
      if (runtime.overrideMismatchStreak !== 0) {
        runtime = { ...runtime, overrideMismatchStreak: 0 };
      }
    } else {
      const streak = (runtime.overrideMismatchStreak || 0) + 1;
      if (streak < OVERRIDE_MISMATCH_STREAK_REQUIRED) {
        runtime = {
          ...runtime,
          overrideMismatchStreak: streak,
          lastError: formatOverrideMismatch(input.liveNest, lastApplied, streak),
        };
        // Keep planning (noop / quiet / apply) — do not pause yet.
      } else {
        runtime = withConfirmedManualOverride(
          runtime,
          input.liveNest,
          now,
          config.overridePauseMinutes,
        );
        return {
          action: "skip",
          reason: "manual_override_detected",
          bucket,
          intent,
          desiredTargetF,
          runtime,
        };
      }
    }
  }

  if (
    runtime.lastAppliedIntent === intent &&
    runtime.lastAppliedTargetF === desiredTargetF &&
    runtime.lastAppliedMode === "HEAT"
  ) {
    runtime = {
      ...runtime,
      pendingIntent: null,
      pendingSince: null,
      lastSkipReason: null,
    };
    return {
      action: "noop",
      reason: "already_applied",
      bucket,
      intent,
      desiredTargetF,
      runtime,
    };
  }

  if (runtime.pendingIntent !== intent) {
    runtime = {
      ...runtime,
      pendingIntent: intent,
      pendingSince: now.toISOString(),
      lastSkipReason: null,
    };
  }

  const remaining = quietRemainingMs(
    runtime,
    intent,
    config.quietPeriodMinutes,
    now,
  );

  if (remaining > 0) {
    return {
      action: "wait",
      reason: "quiet_period",
      bucket,
      intent,
      desiredTargetF,
      quietRemainingMs: remaining,
      runtime,
    };
  }

  return {
    action: "apply",
    reason:
      intent === "night_home" || intent === "night_empty"
        ? "night_quiet_period_elapsed"
        : "quiet_period_elapsed",
    bucket,
    intent,
    mode: "HEAT",
    targetF: desiredTargetF,
    runtime,
  };
}

/** After a successful Nest write from automation. */
export function withSuccessfulApply(
  runtime: PresenceHeatRuntime,
  intent: PresenceHeatIntent,
  targetF: number,
  now: Date,
): PresenceHeatRuntime {
  return {
    ...runtime,
    pendingIntent: null,
    pendingSince: null,
    lastAppliedIntent: intent,
    lastAppliedAt: now.toISOString(),
    lastAppliedMode: "HEAT",
    lastAppliedTargetF: targetF,
    overrideMismatchStreak: 0,
    lastSkipReason: null,
    lastError: null,
    lastTickAt: now.toISOString(),
  };
}

export function buildPresenceHeatStatus(args: {
  config: PresenceHeatConfig;
  runtime: PresenceHeatRuntime;
  people: PresenceHeatPerson[];
  envKillSwitch: boolean;
  now: Date;
}): PresenceHeatStatus {
  const { config, runtime, people, envKillSwitch, now } = args;
  const desired = resolveDesiredHeat(config, people, now);
  const overrideActive = isOverrideActive(runtime, now);
  const quietRemaining =
    runtime.pendingIntent === desired.intent &&
    !overrideActive &&
    config.enabled &&
    !envKillSwitch
      ? quietRemainingMs(runtime, desired.intent, config.quietPeriodMinutes, now)
      : 0;
  return {
    enabled: config.enabled,
    envKillSwitch,
    active: config.enabled && !envKillSwitch,
    bucket: desired.bucket,
    nightActive: desired.nightActive,
    desiredSource: desired.intent,
    pendingIntent: runtime.pendingIntent,
    quietRemainingMs: quietRemaining,
    overrideActive,
    overrideUntil: overrideActive ? runtime.overrideUntil : null,
    lastAppliedIntent: runtime.lastAppliedIntent,
    lastAppliedAt: runtime.lastAppliedAt,
    lastAppliedTargetF: runtime.lastAppliedTargetF,
    desiredTargetF: desired.targetF,
    lastSkipReason: runtime.lastSkipReason,
    lastError: runtime.lastError,
    quietPeriodMinutes: config.quietPeriodMinutes,
    overridePauseMinutes: config.overridePauseMinutes,
    softMinF: config.softMinF,
    softMaxF: config.softMaxF,
    nightEnabled: config.nightEnabled,
    nightStartHour: config.nightStartHour,
    nightStartMinute: config.nightStartMinute,
    nightEndHour: config.nightEndHour,
    nightEndMinute: config.nightEndMinute,
    nightHomeTargetF: clampSoftTargetF(
      config.nightHomeTargetF,
      config.softMinF,
      config.softMaxF,
    ),
    nightEmptyTargetF: clampSoftTargetF(
      config.nightEmptyTargetF,
      config.softMinF,
      config.softMaxF,
    ),
    rules: Object.fromEntries(
      OCCUPANCY_BUCKETS.map((bucket) => [
        bucket,
        {
          mode: "HEAT" as const,
          targetF: ruleTargetF(bucket, config),
        },
      ]),
    ) as Record<OccupancyBucket, PresenceHeatRule>,
  };
}

export function normalizeQuietPeriodMinutes(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_QUIET_PERIOD_MINUTES;
  return Math.min(
    MAX_QUIET_PERIOD_MINUTES,
    Math.max(MIN_QUIET_PERIOD_MINUTES, Math.round(n)),
  );
}

export function normalizeOverridePauseMinutes(raw: unknown): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_OVERRIDE_PAUSE_MINUTES;
  return Math.min(24 * 60, Math.max(1, Math.round(n)));
}

export function normalizeSoftBand(
  minRaw: unknown,
  maxRaw: unknown,
): { softMinF: number; softMaxF: number } {
  let softMinF =
    typeof minRaw === "number" && Number.isFinite(minRaw)
      ? Math.round(minRaw)
      : DEFAULT_SOFT_MIN_F;
  let softMaxF =
    typeof maxRaw === "number" && Number.isFinite(maxRaw)
      ? Math.round(maxRaw)
      : DEFAULT_SOFT_MAX_F;
  softMinF = Math.min(90, Math.max(50, softMinF));
  softMaxF = Math.min(90, Math.max(50, softMaxF));
  if (softMinF > softMaxF) {
    const t = softMinF;
    softMinF = softMaxF;
    softMaxF = t;
  }
  return { softMinF, softMaxF };
}

export function bucketLabel(bucket: OccupancyBucket): string {
  switch (bucket) {
    case "nobody_home":
      return "Nobody home";
    case "just_hugo":
      return "Just Hugo";
    case "just_caroline":
      return "Just Caroline";
    case "both_parents":
      return "Both parents";
    case "at_least_one_kid":
      return "Kid(s) home";
  }
}

export function formatQuietRemaining(ms: number): string {
  if (ms <= 0) return "now";
  const mins = Math.ceil(ms / 60_000);
  if (mins <= 1) return "about 1 min";
  return `about ${mins} min`;
}

export type StoredPresenceHeat = {
  config: PresenceHeatConfig;
  runtime: PresenceHeatRuntime;
};

function parseRule(raw: unknown, fallback: PresenceHeatRule): PresenceHeatRule {
  if (!raw || typeof raw !== "object") return fallback;
  const o = raw as { mode?: unknown; targetF?: unknown };
  const targetF =
    typeof o.targetF === "number" && Number.isFinite(o.targetF)
      ? Math.round(o.targetF)
      : fallback.targetF;
  return { mode: "HEAT", targetF };
}

function parseRoles(raw: unknown): Record<string, PresenceHeatRole> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, PresenceHeatRole> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === "string" && (PRESENCE_HEAT_ROLES as readonly string[]).includes(v)) {
      out[k] = v as PresenceHeatRole;
    }
  }
  return out;
}

function parseIntent(raw: unknown): PresenceHeatIntent | null {
  if (typeof raw !== "string") return null;
  if ((OCCUPANCY_BUCKETS as readonly string[]).includes(raw)) return raw as OccupancyBucket;
  if (raw === "night_home" || raw === "night_empty") return raw;
  // Legacy single "night" → treat as night_home for migration.
  if (raw === "night") return "night_home";
  return null;
}

function normalizeClockHour(raw: unknown, fallback: number): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return clampHour(n);
}

function normalizeClockMinute(raw: unknown, fallback: number): number {
  const n = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return clampMinute(n);
}

function parseRuntime(raw: unknown): PresenceHeatRuntime {
  const empty = emptyPresenceHeatRuntime();
  if (!raw || typeof raw !== "object") return empty;
  const o = raw as Record<string, unknown>;
  const iso = (v: unknown) =>
    typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null;
  const num = (v: unknown) =>
    typeof v === "number" && Number.isFinite(v) ? Math.round(v) : null;
  // Migrate legacy pendingBucket / lastAppliedBucket fields.
  const pendingIntent =
    parseIntent(o.pendingIntent) ?? parseIntent(o.pendingBucket);
  const lastAppliedIntent =
    parseIntent(o.lastAppliedIntent) ?? parseIntent(o.lastAppliedBucket);
  const streakRaw = o.overrideMismatchStreak;
  const overrideMismatchStreak =
    typeof streakRaw === "number" && Number.isFinite(streakRaw)
      ? Math.max(0, Math.min(100, Math.round(streakRaw)))
      : 0;
  return {
    pendingIntent,
    pendingSince: iso(o.pendingSince),
    lastAppliedIntent,
    lastAppliedAt: iso(o.lastAppliedAt),
    lastAppliedMode: o.lastAppliedMode === "HEAT" ? "HEAT" : null,
    lastAppliedTargetF: num(o.lastAppliedTargetF),
    overrideUntil: iso(o.overrideUntil),
    overrideMismatchStreak,
    lastSkipReason: typeof o.lastSkipReason === "string" ? o.lastSkipReason : null,
    lastError: typeof o.lastError === "string" ? o.lastError : null,
    lastTickAt: iso(o.lastTickAt),
  };
}

function parseConfig(raw: unknown): PresenceHeatConfig {
  if (!raw || typeof raw !== "object") return defaultPresenceHeatConfig();
  const o = raw as Record<string, unknown>;
  const { softMinF, softMaxF } = normalizeSoftBand(o.softMinF, o.softMaxF);
  const rulesIn =
    o.rules && typeof o.rules === "object" && !Array.isArray(o.rules)
      ? (o.rules as Record<string, unknown>)
      : {};
  const rules = { ...DEFAULT_HEAT_RULES } as Record<OccupancyBucket, PresenceHeatRule>;
  for (const bucket of OCCUPANCY_BUCKETS) {
    rules[bucket] = parseRule(rulesIn[bucket], DEFAULT_HEAT_RULES[bucket]);
  }
  // Legacy single nightTargetF → both home/empty until split fields exist.
  const legacyNight =
    typeof o.nightTargetF === "number" && Number.isFinite(o.nightTargetF)
      ? Math.round(o.nightTargetF)
      : null;
  const nightHomeRaw =
    typeof o.nightHomeTargetF === "number" && Number.isFinite(o.nightHomeTargetF)
      ? Math.round(o.nightHomeTargetF)
      : (legacyNight ?? DEFAULT_NIGHT_HOME_TARGET_F);
  const nightEmptyRaw =
    typeof o.nightEmptyTargetF === "number" && Number.isFinite(o.nightEmptyTargetF)
      ? Math.round(o.nightEmptyTargetF)
      : legacyNight != null
        ? Math.min(legacyNight, DEFAULT_NIGHT_EMPTY_TARGET_F)
        : DEFAULT_NIGHT_EMPTY_TARGET_F;
  return {
    enabled: o.enabled === true,
    quietPeriodMinutes: normalizeQuietPeriodMinutes(o.quietPeriodMinutes),
    overridePauseMinutes: normalizeOverridePauseMinutes(o.overridePauseMinutes),
    softMinF,
    softMaxF,
    nightEnabled: o.nightEnabled !== false,
    nightStartHour: normalizeClockHour(o.nightStartHour, DEFAULT_NIGHT_START_HOUR),
    nightStartMinute: normalizeClockMinute(o.nightStartMinute, DEFAULT_NIGHT_START_MINUTE),
    nightEndHour: normalizeClockHour(o.nightEndHour, DEFAULT_NIGHT_END_HOUR),
    nightEndMinute: normalizeClockMinute(o.nightEndMinute, DEFAULT_NIGHT_END_MINUTE),
    nightHomeTargetF: clampSoftTargetF(nightHomeRaw, softMinF, softMaxF),
    nightEmptyTargetF: clampSoftTargetF(nightEmptyRaw, softMinF, softMaxF),
    roles: parseRoles(o.roles),
    rules,
  };
}

/** Normalize on-disk / API JSON into config + runtime (no I/O). */
export function normalizeStoredPresenceHeat(raw: unknown): StoredPresenceHeat {
  if (!raw || typeof raw !== "object") {
    return { config: defaultPresenceHeatConfig(), runtime: emptyPresenceHeatRuntime() };
  }
  const o = raw as Record<string, unknown>;
  const configRaw = o.config && typeof o.config === "object" ? o.config : o;
  const runtimeRaw =
    o.runtime && typeof o.runtime === "object"
      ? o.runtime
      : {
          pendingIntent: o.pendingIntent,
          pendingBucket: o.pendingBucket,
          pendingSince: o.pendingSince,
          lastAppliedIntent: o.lastAppliedIntent,
          lastAppliedBucket: o.lastAppliedBucket,
          lastAppliedAt: o.lastAppliedAt,
          lastAppliedMode: o.lastAppliedMode,
          lastAppliedTargetF: o.lastAppliedTargetF,
          overrideUntil: o.overrideUntil,
          overrideMismatchStreak: o.overrideMismatchStreak,
          lastSkipReason: o.lastSkipReason,
          lastError: o.lastError,
          lastTickAt: o.lastTickAt,
        };
  return {
    config: parseConfig(configRaw),
    runtime: parseRuntime(runtimeRaw),
  };
}

export function intentLabel(intent: PresenceHeatIntent): string {
  if (intent === "night_home") return "Night (someone home)";
  if (intent === "night_empty") return "Night (empty)";
  return bucketLabel(intent);
}

/** 12-hour Pacific clock face for night window copy (e.g. 22:30 → "10:30pm"). */
export function formatPresenceHeatClock(hour: number, minute: number): string {
  const h = clampHour(hour);
  const m = clampMinute(minute);
  const ampm = h >= 12 ? "pm" : "am";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, "0")}${ampm}`;
}

export function formatPresenceHeatNightWindow(args: {
  nightStartHour: number;
  nightStartMinute: number;
  nightEndHour: number;
  nightEndMinute: number;
}): string {
  return `${formatPresenceHeatClock(args.nightStartHour, args.nightStartMinute)}–${formatPresenceHeatClock(args.nightEndHour, args.nightEndMinute)} PT`;
}

export type PresenceHeatRulesView = Pick<
  PresenceHeatStatus,
  | "enabled"
  | "envKillSwitch"
  | "quietPeriodMinutes"
  | "overridePauseMinutes"
  | "softMinF"
  | "softMaxF"
  | "nightEnabled"
  | "nightStartHour"
  | "nightStartMinute"
  | "nightEndHour"
  | "nightEndMinute"
  | "nightHomeTargetF"
  | "nightEmptyTargetF"
  | "rules"
>;

/**
 * Concise human-readable presence-heat rules for the Indoor widget
 * (not a live status line — who→temp, night, quiet, override, on/off).
 */
export function formatPresenceHeatRulesSummary(s: PresenceHeatRulesView): string {
  const status = s.envKillSwitch
    ? "Off (env kill-switch)"
    : s.enabled
      ? "On"
      : "Off";
  const dayBits = OCCUPANCY_BUCKETS.map(
    (bucket) => `${bucketLabel(bucket)} ${s.rules[bucket]?.targetF ?? "?"}°`,
  ).join(" · ");
  const night = !s.nightEnabled
    ? "Night schedule off"
    : `Night ${formatPresenceHeatNightWindow(s)}: home ${s.nightHomeTargetF}° · empty ${s.nightEmptyTargetF}°`;
  return [
    `Presence heat · ${status}`,
    `Day: ${dayBits}`,
    night,
    `Quiet ${s.quietPeriodMinutes} min · Manual pause ${s.overridePauseMinutes} min · Soft ${s.softMinF}–${s.softMaxF}°F`,
  ].join("\n");
}

/** Marker so the chat chip can label presence-heat clips as Heat rules (not File). */
export const PRESENCE_HEAT_RULES_CLIP_HEADING = "# Nest presence-heat rules";
export const PRESENCE_HEAT_CLIP_NAME = "nest/presence-heat-rules";

const MAX_CLIP_CHARS = 60_000;

function truncateClip(text: string, max = MAX_CLIP_CHARS): { text: string; truncated: boolean } {
  if (text.length <= max) return { text, truncated: false };
  const cut = text.slice(0, max);
  const kept = cut.slice(0, Math.max(cut.lastIndexOf("\n"), 0));
  const dropped = text.slice(kept.length).split("\n").filter(Boolean).length;
  return {
    text: `${kept}\n…(truncated: ${dropped} more line(s) not shown)`,
    truncated: true,
  };
}

/** Structural match for `ChatAttachment` — kept local so this module stays import-free for node --test. */
export type PresenceHeatChatAttachment = {
  name: string;
  kind: "text";
  summary: string;
  text: string;
  truncated?: boolean;
};

/**
 * Parse nest_presence_heat action=set args from the agent (or PATCH body-like
 * objects). Accepts clip-friendly aliases (`night_empty`, `night_home`) and a
 * nested `rules` map so the model cannot silently no-op after Add to chat.
 */
export type PresenceHeatToolSetPatch = {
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
  rules?: Partial<Record<OccupancyBucket, number>>;
  pause?: boolean;
  clearOverride?: boolean;
};

export function parsePresenceHeatToolSetArgs(
  args: Record<string, unknown>,
): { patch: PresenceHeatToolSetPatch; recognizedKeys: string[] } {
  const num = (v: unknown): number | undefined => {
    if (v === undefined || v === null || v === "") return undefined;
    const n = typeof v === "number" ? v : Number(v);
    return Number.isFinite(n) ? n : undefined;
  };
  const bool = (v: unknown): boolean | undefined =>
    typeof v === "boolean"
      ? v
      : v === "true"
        ? true
        : v === "false"
          ? false
          : undefined;

  const recognizedKeys: string[] = [];
  const patch: PresenceHeatToolSetPatch = {};

  const takeBool = (key: keyof PresenceHeatToolSetPatch, ...aliases: string[]) => {
    for (const k of [key as string, ...aliases]) {
      if (!(k in args)) continue;
      const v = bool(args[k]);
      if (v === undefined) continue;
      (patch as Record<string, unknown>)[key] = v;
      recognizedKeys.push(k);
      return;
    }
  };
  const takeNum = (key: keyof PresenceHeatToolSetPatch, ...aliases: string[]) => {
    for (const k of [key as string, ...aliases]) {
      if (!(k in args)) continue;
      const v = num(args[k]);
      if (v === undefined) continue;
      (patch as Record<string, unknown>)[key] = v;
      recognizedKeys.push(k);
      return;
    }
  };

  takeBool("enabled");
  takeNum("quietPeriodMinutes");
  takeNum("overridePauseMinutes");
  takeNum("softMinF");
  takeNum("softMaxF");
  takeBool("nightEnabled");
  takeNum("nightStartHour");
  takeNum("nightStartMinute");
  takeNum("nightEndHour");
  takeNum("nightEndMinute");
  // Clip lists night_home / night_empty; tool schema uses camelCase — accept both.
  takeNum("nightHomeTargetF", "night_home", "nightHome");
  takeNum("nightEmptyTargetF", "night_empty", "nightEmpty");
  takeBool("pause");
  takeBool("clearOverride");

  const rules: Partial<Record<OccupancyBucket, number>> = {};
  for (const bucket of OCCUPANCY_BUCKETS) {
    if (args[bucket] !== undefined) {
      const n = num(args[bucket]);
      if (n !== undefined) {
        rules[bucket] = n;
        recognizedKeys.push(bucket);
      }
    }
  }
  // Nested rules: { nobody_home: 62 } or { nobody_home: { targetF: 62 } }
  const nested = args.rules;
  if (nested && typeof nested === "object" && !Array.isArray(nested)) {
    for (const bucket of OCCUPANCY_BUCKETS) {
      if (rules[bucket] !== undefined) continue;
      const entry = (nested as Record<string, unknown>)[bucket];
      if (entry === undefined) continue;
      const n =
        typeof entry === "number" || typeof entry === "string"
          ? num(entry)
          : entry && typeof entry === "object"
            ? num((entry as { targetF?: unknown }).targetF)
            : undefined;
      if (n !== undefined) {
        rules[bucket] = n;
        recognizedKeys.push(`rules.${bucket}`);
      }
    }
  }
  if (Object.keys(rules).length) patch.rules = rules;

  return { patch, recognizedKeys };
}

/**
 * Build a chat composer attachment from the Indoor presence-heat rules view
 * so the family can ask for plain-language adjustments (e.g. "make night empty 58").
 */
export function presenceHeatRulesToChatAttachment(
  s: PresenceHeatRulesView,
): PresenceHeatChatAttachment {
  const status = s.envKillSwitch
    ? "off (env kill-switch NEST_PRESENCE_HEAT_ENABLED=0)"
    : s.enabled
      ? "on"
      : "off";

  const dayLines = OCCUPANCY_BUCKETS.map((bucket) => {
    const target = s.rules[bucket]?.targetF;
    return `- ${bucket}: ${target}°F`;
  });

  const nightLines = !s.nightEnabled
    ? ["Night schedule: disabled"]
    : [
        `Night window (Pacific): ${formatPresenceHeatNightWindow(s)}`,
        `- nightHomeTargetF (anyone home / night_home): ${s.nightHomeTargetF}°F`,
        `- nightEmptyTargetF (house empty / night_empty): ${s.nightEmptyTargetF}°F`,
      ];

  const body = [
    PRESENCE_HEAT_RULES_CLIP_HEADING,
    "",
    `Automation: ${status}`,
    `Quiet period: ${s.quietPeriodMinutes} minutes`,
    `Manual override pause: ${s.overridePauseMinutes} minutes`,
    `Soft band: ${s.softMinF}–${s.softMaxF}°F`,
    "",
    "Daytime occupancy → HEAT (nest_presence_heat parameter names):",
    ...dayLines,
    "",
    ...nightLines,
    "",
    "Tool parameters for nest_presence_heat action=set:",
    "enabled, quietPeriodMinutes, overridePauseMinutes, softMinF, softMaxF,",
    "nightEnabled, nightStartHour, nightStartMinute, nightEndHour, nightEndMinute,",
    "nightHomeTargetF, nightEmptyTargetF,",
    "nobody_home, just_hugo, just_caroline, both_parents, at_least_one_kid,",
    "clearOverride, pause.",
    "",
    "Human summary:",
    formatPresenceHeatRulesSummary(s),
    "",
    "Board clip (Heat rules). When the family asks to change these rules, call nest_presence_heat action=set using the exact tool parameter names above (e.g. nightEmptyTargetF=58 for “make night empty 58”). Soft band clamps temps. Rule changes do not write Nest immediately — quiet period still applies.",
  ].join("\n");

  const cut = truncateClip(body);
  const summary = `Presence heat · ${status} · night empty ${s.nightEmptyTargetF}°`;
  return {
    name: PRESENCE_HEAT_CLIP_NAME,
    kind: "text",
    summary: cut.truncated ? `${summary} · truncated` : summary,
    text: cut.text,
    ...(cut.truncated ? { truncated: true } : {}),
  };
}

export function isPresenceHeatRulesAttachment(a: {
  name: string;
  text: string;
}): boolean {
  if (a.name.replace(/^\/+/, "").toLowerCase().startsWith("nest/presence-heat")) {
    return true;
  }
  return a.text.trimStart().startsWith(PRESENCE_HEAT_RULES_CLIP_HEADING);
}
