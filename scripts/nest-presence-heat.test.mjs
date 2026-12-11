import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_HEAT_RULES,
  DEFAULT_NIGHT_EMPTY_TARGET_F,
  DEFAULT_NIGHT_HOME_TARGET_F,
  bucketLabel,
  buildPresenceHeatStatus,
  clampSoftTargetF,
  defaultPresenceHeatConfig,
  defaultRoleForPersonPath,
  deriveOccupancyBucket,
  emptyPresenceHeatRuntime,
  isInNightWindow,
  nestLooksManuallyChanged,
  planPresenceHeatTick,
  quietRemainingMs,
  resolveDesiredHeat,
  resolvePresenceHeatRole,
  withManualOverride,
  withSuccessfulApply,
  normalizeStoredPresenceHeat,
  OVERRIDE_APPLY_SETTLE_MS,
  OVERRIDE_MISMATCH_STREAK_REQUIRED,
} from "../src/lib/nest-presence-heat-format.ts";

/** Drive N consecutive mismatch ticks until override confirms (or fail). */
function confirmOverrideTicks({ config, runtime, peopleRows, from, liveNest }) {
  let rt = runtime;
  let decision = null;
  const t0 = from.getTime();
  for (let i = 0; i < OVERRIDE_MISMATCH_STREAK_REQUIRED; i++) {
    decision = planPresenceHeatTick({
      config,
      runtime: rt,
      people: people(...peopleRows),
      now: new Date(t0 + i * 60_000),
      envAllowed: true,
      liveNest,
    });
    rt = decision.runtime;
  }
  return decision;
}

const cfg = () => defaultPresenceHeatConfig();
const people = (...rows) =>
  rows.map(([personPath, home]) => ({ personPath, home }));

/** 10:00am Pacific in December (PST = UTC-8) — daytime. */
const DAY = new Date("2026-12-07T18:00:00.000Z");
/** 10:45pm Pacific Dec 7 — inside night window (22:30–06:30). */
const NIGHT = new Date("2026-12-08T06:45:00.000Z");
/** 6:00am Pacific — still night (before exclusive 6:30am end). */
const NIGHT_EARLY_MORNING = new Date("2026-12-08T14:00:00.000Z");
/** 6:30am Pacific — night ended. */
const AFTER_NIGHT = new Date("2026-12-08T14:30:00.000Z");

test("default roles: hugo/caroline parents, others kids", () => {
  assert.equal(defaultRoleForPersonPath("members/hugo"), "parent_hugo");
  assert.equal(defaultRoleForPersonPath("people/caroline.md"), "parent_caroline");
  assert.equal(defaultRoleForPersonPath("members/caro"), "parent_caroline");
  assert.equal(defaultRoleForPersonPath("members/maya"), "kid");
});

test("kid-home wins over parents", () => {
  assert.equal(
    deriveOccupancyBucket(
      people(["members/hugo", true], ["members/caroline", true], ["members/maya", true]),
    ),
    "at_least_one_kid",
  );
});

test("both parents / solo / nobody", () => {
  assert.equal(
    deriveOccupancyBucket(people(["members/hugo", true], ["members/caroline", true])),
    "both_parents",
  );
  assert.equal(deriveOccupancyBucket(people(["members/hugo", true])), "just_hugo");
  assert.equal(deriveOccupancyBucket(people(["members/caroline", true])), "just_caroline");
  assert.equal(
    deriveOccupancyBucket(people(["members/hugo", false], ["members/maya", false])),
    "nobody_home",
  );
});

test("soft clamp 55–72", () => {
  assert.equal(clampSoftTargetF(50, 55, 72), 55);
  assert.equal(clampSoftTargetF(80, 55, 72), 72);
  assert.equal(clampSoftTargetF(66, 55, 72), 66);
});

test("default rule table and night home/empty defaults", () => {
  assert.equal(DEFAULT_HEAT_RULES.nobody_home.targetF, 62);
  assert.equal(DEFAULT_HEAT_RULES.just_hugo.targetF, 66);
  assert.equal(DEFAULT_HEAT_RULES.just_caroline.targetF, 68);
  assert.equal(DEFAULT_HEAT_RULES.both_parents.targetF, 67);
  assert.equal(DEFAULT_HEAT_RULES.at_least_one_kid.targetF, 70);
  assert.equal(DEFAULT_NIGHT_HOME_TARGET_F, 64);
  assert.equal(DEFAULT_NIGHT_EMPTY_TARGET_F, 60);
  const c = cfg();
  assert.equal(c.nightStartHour, 22);
  assert.equal(c.nightStartMinute, 30);
  assert.equal(c.nightEndHour, 6);
  assert.equal(c.nightEndMinute, 30);
});

test("night window 10:30pm–6:30am Pacific (exclusive end)", () => {
  assert.equal(isInNightWindow(DAY, 22, 6, 30, 30), false);
  assert.equal(isInNightWindow(NIGHT, 22, 6, 30, 30), true);
  assert.equal(isInNightWindow(NIGHT_EARLY_MORNING, 22, 6, 30, 30), true);
  assert.equal(isInNightWindow(AFTER_NIGHT, 22, 6, 30, 30), false);
  // 10:29pm PT = 06:29 UTC Dec 8 — not yet night
  assert.equal(
    isInNightWindow(new Date("2026-12-08T06:29:00.000Z"), 22, 6, 30, 30),
    false,
  );
});

test("night overrides daytime buckets with home vs empty only", () => {
  const config = cfg();
  const home = resolveDesiredHeat(config, people(["members/hugo", true]), NIGHT);
  assert.equal(home.nightActive, true);
  assert.equal(home.intent, "night_home");
  assert.equal(home.targetF, 64);
  assert.equal(home.bucket, "just_hugo"); // occupancy still reported

  const kids = resolveDesiredHeat(
    config,
    people(["members/maya", true], ["members/hugo", true]),
    NIGHT,
  );
  assert.equal(kids.intent, "night_home");
  assert.equal(kids.targetF, 64); // not daytime 70

  const empty = resolveDesiredHeat(config, people(["members/hugo", false]), NIGHT);
  assert.equal(empty.intent, "night_empty");
  assert.equal(empty.targetF, 60);
});

test("quiet period waits then applies; bucket flip resets timer", () => {
  const config = { ...cfg(), enabled: true, quietPeriodMinutes: 15 };
  const t0 = DAY;
  const first = planPresenceHeatTick({
    config,
    runtime: emptyPresenceHeatRuntime(),
    people: people(["members/hugo", true]),
    now: t0,
    envAllowed: true,
  });
  assert.equal(first.action, "wait");
  assert.equal(first.intent, "just_hugo");
  assert.ok(first.quietRemainingMs > 14 * 60_000);

  const mid = new Date(t0.getTime() + 10 * 60_000);
  const waiting = planPresenceHeatTick({
    config,
    runtime: first.runtime,
    people: people(["members/hugo", true]),
    now: mid,
    envAllowed: true,
  });
  assert.equal(waiting.action, "wait");

  const flipped = planPresenceHeatTick({
    config,
    runtime: waiting.runtime,
    people: people(["members/caroline", true]),
    now: mid,
    envAllowed: true,
  });
  assert.equal(flipped.action, "wait");
  assert.equal(flipped.intent, "just_caroline");
  assert.ok(flipped.quietRemainingMs > 14 * 60_000);

  const due = new Date(mid.getTime() + 15 * 60_000);
  const apply = planPresenceHeatTick({
    config,
    runtime: flipped.runtime,
    people: people(["members/caroline", true]),
    now: due,
    envAllowed: true,
  });
  assert.equal(apply.action, "apply");
  assert.equal(apply.targetF, 68);
  assert.equal(apply.mode, "HEAT");
  assert.equal(apply.intent, "just_caroline");
});

test("quiet period 0 applies on the first tick", () => {
  const config = { ...cfg(), enabled: true, quietPeriodMinutes: 0 };
  const decision = planPresenceHeatTick({
    config,
    runtime: emptyPresenceHeatRuntime(),
    people: people(["members/hugo", true]),
    now: DAY,
    envAllowed: true,
  });
  assert.equal(decision.action, "apply");
  assert.equal(decision.intent, "just_hugo");
  assert.equal(decision.targetF, 66);
});

test("night quiet period then applies night_home", () => {
  const config = { ...cfg(), enabled: true, quietPeriodMinutes: 15 };
  const first = planPresenceHeatTick({
    config,
    runtime: emptyPresenceHeatRuntime(),
    people: people(["members/hugo", true]),
    now: NIGHT,
    envAllowed: true,
  });
  assert.equal(first.action, "wait");
  assert.equal(first.intent, "night_home");
  assert.equal(first.desiredTargetF, 64);

  const due = new Date(NIGHT.getTime() + 15 * 60_000);
  const apply = planPresenceHeatTick({
    config,
    runtime: first.runtime,
    people: people(["members/hugo", true]),
    now: due,
    envAllowed: true,
  });
  assert.equal(apply.action, "apply");
  assert.equal(apply.intent, "night_home");
  assert.equal(apply.targetF, 64);
});

test("disabled and env kill-switch never apply", () => {
  const config = { ...cfg(), enabled: false };
  const off = planPresenceHeatTick({
    config,
    runtime: emptyPresenceHeatRuntime(),
    people: people(["members/hugo", true]),
    now: DAY,
    envAllowed: true,
  });
  assert.equal(off.action, "skip");
  assert.equal(off.reason, "disabled");

  const killed = planPresenceHeatTick({
    config: { ...cfg(), enabled: true },
    runtime: emptyPresenceHeatRuntime(),
    people: people(["members/hugo", true]),
    now: DAY,
    envAllowed: false,
  });
  assert.equal(killed.action, "skip");
  assert.equal(killed.reason, "env_kill_switch");
});

test("manual override pauses for 60 minutes", () => {
  const config = { ...cfg(), enabled: true, overridePauseMinutes: 60 };
  const now = DAY;
  let runtime = withSuccessfulApply(
    emptyPresenceHeatRuntime(),
    "just_hugo",
    66,
    new Date(now.getTime() - 30 * 60_000),
  );
  runtime = withManualOverride(runtime, now, 60);
  assert.ok(runtime.overrideUntil);

  const skipped = planPresenceHeatTick({
    config,
    runtime,
    people: people(["members/hugo", true]),
    now: new Date(now.getTime() + 10 * 60_000),
    envAllowed: true,
  });
  assert.equal(skipped.action, "skip");
  assert.equal(skipped.reason, "override_active");

  const after = planPresenceHeatTick({
    config,
    runtime,
    people: people(["members/hugo", true]),
    now: new Date(now.getTime() + 61 * 60_000),
    envAllowed: true,
  });
  assert.equal(after.action, "noop");
});

test("live Nest drift starts override only after sustained mismatch streak", () => {
  const config = { ...cfg(), enabled: true };
  const appliedAt = DAY;
  const runtime = withSuccessfulApply(emptyPresenceHeatRuntime(), "just_hugo", 66, appliedAt);
  const from = new Date(appliedAt.getTime() + OVERRIDE_APPLY_SETTLE_MS + 60_000);
  const liveNest = { mode: "HEAT", targetF: 72, online: true, eco: false };

  // First mismatch tick only arms the streak — no pause yet.
  const first = planPresenceHeatTick({
    config,
    runtime,
    people: people(["members/hugo", true]),
    now: from,
    envAllowed: true,
    liveNest,
  });
  assert.notEqual(first.reason, "manual_override_detected");
  assert.equal(first.runtime.overrideUntil, null);
  assert.equal(first.runtime.overrideMismatchStreak, 1);
  assert.equal(first.action, "noop");

  const confirmed = confirmOverrideTicks({
    config,
    runtime,
    peopleRows: [["members/hugo", true]],
    from,
    liveNest,
  });
  assert.equal(confirmed.action, "skip");
  assert.equal(confirmed.reason, "manual_override_detected");
  assert.ok(confirmed.runtime.overrideUntil);
  // Acknowledged live 72 so the same sticky value cannot re-arm forever.
  assert.equal(confirmed.runtime.lastAppliedTargetF, 72);
  assert.equal(confirmed.runtime.overrideMismatchStreak, 0);
  assert.match(confirmed.runtime.lastError ?? "", /72.*66|66.*72/);
});

test("SDM lag right after our apply does not start override", () => {
  const config = { ...cfg(), enabled: true };
  const appliedAt = DAY;
  const runtime = withSuccessfulApply(emptyPresenceHeatRuntime(), "just_hugo", 66, appliedAt);
  // Next tick still reports the previous setpoint — classic SDM read lag.
  const decision = planPresenceHeatTick({
    config,
    runtime,
    people: people(["members/hugo", true]),
    now: new Date(appliedAt.getTime() + 60_000),
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 62, online: true, eco: false },
  });
  assert.notEqual(decision.reason, "manual_override_detected");
  assert.equal(decision.runtime.overrideUntil, null);
  assert.equal(decision.runtime.overrideMismatchStreak, 0);
  assert.equal(decision.action, "noop");
});

test("post-settle lag clears streak when Nest catches up before confirm", () => {
  const config = { ...cfg(), enabled: true };
  const appliedAt = DAY;
  let runtime = withSuccessfulApply(emptyPresenceHeatRuntime(), "just_hugo", 66, appliedAt);
  const from = new Date(appliedAt.getTime() + OVERRIDE_APPLY_SETTLE_MS + 60_000);

  const lag1 = planPresenceHeatTick({
    config,
    runtime,
    people: people(["members/hugo", true]),
    now: from,
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 62, online: true, eco: false },
  });
  assert.equal(lag1.runtime.overrideMismatchStreak, 1);

  // SDM finally shows our apply — streak must reset, no pause.
  const caughtUp = planPresenceHeatTick({
    config,
    runtime: lag1.runtime,
    people: people(["members/hugo", true]),
    now: new Date(from.getTime() + 60_000),
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 66, online: true, eco: false },
  });
  assert.equal(caughtUp.runtime.overrideMismatchStreak, 0);
  assert.equal(caughtUp.runtime.overrideUntil, null);
  assert.equal(caughtUp.action, "noop");
});

test("sticky mismatch after pause resumes toward desired (no forever hold)", () => {
  const config = { ...cfg(), enabled: true, overridePauseMinutes: 60 };
  const now = DAY;
  let runtime = withSuccessfulApply(
    emptyPresenceHeatRuntime(),
    "just_hugo",
    66,
    new Date(now.getTime() - OVERRIDE_APPLY_SETTLE_MS - 60_000),
  );
  const first = confirmOverrideTicks({
    config,
    runtime,
    peopleRows: [["members/hugo", true]],
    from: now,
    liveNest: { mode: "HEAT", targetF: 72, online: true, eco: false },
  });
  assert.equal(first.reason, "manual_override_detected");
  const untilFirst = first.runtime.overrideUntil;
  assert.ok(untilFirst);
  assert.equal(first.runtime.lastAppliedTargetF, 72);
  // Override starts on the Nth streak tick (not the first).
  const confirmedAt = new Date(
    now.getTime() + (OVERRIDE_MISMATCH_STREAK_REQUIRED - 1) * 60_000,
  );

  // Same mismatch 10 minutes later must not push overrideUntil forward.
  const later = planPresenceHeatTick({
    config,
    runtime: first.runtime,
    people: people(["members/hugo", true]),
    now: new Date(confirmedAt.getTime() + 10 * 60_000),
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 72, online: true, eco: false },
  });
  assert.equal(later.reason, "override_active");
  assert.equal(later.runtime.overrideUntil, untilFirst);

  // After 60m, live still at 72 (Nest schedule / human left it). Acknowledged
  // lastApplied=72 means we must NOT re-detect override — default quiet 0 → apply 66.
  const after = planPresenceHeatTick({
    config,
    runtime: first.runtime,
    people: people(["members/hugo", true]),
    now: new Date(confirmedAt.getTime() + 61 * 60_000),
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 72, online: true, eco: false },
  });
  assert.notEqual(after.reason, "manual_override_detected");
  assert.equal(after.runtime.overrideUntil, null);
  assert.equal(after.action, "apply");
  assert.equal(after.intent, "just_hugo");
  assert.equal(after.targetF, 66);
});

test("eco and offline skip without clearing Eco", () => {
  const config = { ...cfg(), enabled: true };
  const now = DAY;
  const runtime = emptyPresenceHeatRuntime();
  runtime.pendingIntent = "nobody_home";
  runtime.pendingSince = new Date(now.getTime() - 20 * 60_000).toISOString();

  const eco = planPresenceHeatTick({
    config,
    runtime,
    people: [],
    now,
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 62, online: true, eco: true },
  });
  assert.equal(eco.action, "skip");
  assert.equal(eco.reason, "eco_mode");

  // Eco with a comfort setpoint far from lastApplied must not look like a manual override.
  const applied = withSuccessfulApply(emptyPresenceHeatRuntime(), "nobody_home", 62, new Date(now.getTime() - 10 * 60_000));
  const ecoDrift = planPresenceHeatTick({
    config,
    runtime: applied,
    people: [],
    now,
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 50, online: true, eco: true },
  });
  assert.equal(ecoDrift.reason, "eco_mode");
  assert.equal(ecoDrift.runtime.overrideUntil, null);

  const offline = planPresenceHeatTick({
    config,
    runtime,
    people: [],
    now,
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 62, online: false, eco: false },
  });
  assert.equal(offline.action, "skip");
  assert.equal(offline.reason, "offline");
});

test("nestLooksManuallyChanged epsilon and HEATCOOL heat floor", () => {
  assert.equal(
    nestLooksManuallyChanged({ mode: "HEAT", targetF: 66 }, { mode: "HEAT", targetF: 66 }),
    false,
  );
  assert.equal(
    nestLooksManuallyChanged({ mode: "HEAT", targetF: 67 }, { mode: "HEAT", targetF: 66 }),
    false,
  );
  assert.equal(
    nestLooksManuallyChanged({ mode: "HEAT", targetF: 68 }, { mode: "HEAT", targetF: 66 }),
    true,
  );
  assert.equal(
    nestLooksManuallyChanged({ mode: "COOL", targetF: 66 }, { mode: "HEAT", targetF: 66 }),
    true,
  );
  assert.equal(
    nestLooksManuallyChanged({ mode: "OFF", targetF: null }, { mode: "HEAT", targetF: 66 }),
    true,
  );
  // Range mode with the same heat floor is benign Nest churn, not a manual change.
  assert.equal(
    nestLooksManuallyChanged(
      { mode: "HEATCOOL", targetF: null, heatF: 66 },
      { mode: "HEAT", targetF: 66 },
    ),
    false,
  );
  assert.equal(
    nestLooksManuallyChanged(
      { mode: "HEATCOOL", targetF: null, heatF: 70 },
      { mode: "HEAT", targetF: 66 },
    ),
    true,
  );
  // Missing setpoint during a poll → not enough evidence.
  assert.equal(
    nestLooksManuallyChanged({ mode: "HEAT", targetF: null }, { mode: "HEAT", targetF: 66 }),
    false,
  );
});

test("quietRemainingMs and labels", () => {
  const now = new Date("2026-12-07T18:15:00.000Z");
  const remaining = quietRemainingMs(
    {
      pendingIntent: "just_hugo",
      pendingSince: "2026-12-07T18:00:00.000Z",
    },
    "just_hugo",
    15,
    now,
  );
  assert.equal(remaining, 0);
  assert.equal(bucketLabel("at_least_one_kid"), "Kid(s) home");
  assert.equal(resolvePresenceHeatRole("members/maya", { "members/maya": "kid" }), "kid");
});

test("store normalize defaults: off, soft 55–72, night 10:30–6:30 / 64+60", () => {
  const stored = normalizeStoredPresenceHeat({});
  assert.equal(stored.config.enabled, false);
  assert.equal(stored.config.quietPeriodMinutes, 0);
  assert.equal(stored.config.overridePauseMinutes, 60);
  assert.equal(stored.config.softMinF, 55);
  assert.equal(stored.config.softMaxF, 72);
  assert.equal(stored.config.rules.just_hugo.targetF, 66);
  assert.equal(stored.config.nightEnabled, true);
  assert.equal(stored.config.nightStartHour, 22);
  assert.equal(stored.config.nightStartMinute, 30);
  assert.equal(stored.config.nightEndHour, 6);
  assert.equal(stored.config.nightEndMinute, 30);
  assert.equal(stored.config.nightHomeTargetF, 64);
  assert.equal(stored.config.nightEmptyTargetF, 60);
});

test("buildPresenceHeatStatus includes soft-clamped daytime rules", () => {
  const status = buildPresenceHeatStatus({
    config: {
      ...cfg(),
      rules: {
        ...cfg().rules,
        just_hugo: { mode: "HEAT", targetF: 90 },
      },
    },
    runtime: emptyPresenceHeatRuntime(),
    people: [],
    envKillSwitch: false,
    now: new Date("2026-12-07T20:00:00.000Z"),
  });
  assert.equal(status.rules.just_hugo.targetF, 72);
  assert.equal(status.rules.nobody_home.targetF, 62);
  assert.equal(status.nightEmptyTargetF, 60);
});
