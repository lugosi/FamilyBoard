import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_HEAT_RULES,
  bucketLabel,
  clampSoftTargetF,
  defaultPresenceHeatConfig,
  defaultRoleForPersonPath,
  deriveOccupancyBucket,
  emptyPresenceHeatRuntime,
  nestLooksManuallyChanged,
  planPresenceHeatTick,
  quietRemainingMs,
  resolvePresenceHeatRole,
  withManualOverride,
  withSuccessfulApply,
  normalizeStoredPresenceHeat,
} from "../src/lib/nest-presence-heat-format.ts";

const cfg = () => defaultPresenceHeatConfig();
const people = (...rows) =>
  rows.map(([personPath, home]) => ({ personPath, home }));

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

test("default rule table matches Master locks", () => {
  assert.equal(DEFAULT_HEAT_RULES.nobody_home.targetF, 62);
  assert.equal(DEFAULT_HEAT_RULES.just_hugo.targetF, 66);
  assert.equal(DEFAULT_HEAT_RULES.just_caroline.targetF, 68);
  assert.equal(DEFAULT_HEAT_RULES.both_parents.targetF, 67);
  assert.equal(DEFAULT_HEAT_RULES.at_least_one_kid.targetF, 70);
});

test("quiet period waits then applies; bucket flip resets timer", () => {
  const config = { ...cfg(), enabled: true };
  const t0 = new Date("2026-12-07T18:00:00.000Z");
  const first = planPresenceHeatTick({
    config,
    runtime: emptyPresenceHeatRuntime(),
    people: people(["members/hugo", true]),
    now: t0,
    envAllowed: true,
  });
  assert.equal(first.action, "wait");
  assert.equal(first.bucket, "just_hugo");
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

  // Flip to Caroline — timer resets.
  const flipped = planPresenceHeatTick({
    config,
    runtime: waiting.runtime,
    people: people(["members/caroline", true]),
    now: mid,
    envAllowed: true,
  });
  assert.equal(flipped.action, "wait");
  assert.equal(flipped.bucket, "just_caroline");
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
});

test("disabled and env kill-switch never apply", () => {
  const config = { ...cfg(), enabled: false };
  const now = new Date("2026-12-07T18:00:00.000Z");
  const off = planPresenceHeatTick({
    config,
    runtime: emptyPresenceHeatRuntime(),
    people: people(["members/hugo", true]),
    now,
    envAllowed: true,
  });
  assert.equal(off.action, "skip");
  assert.equal(off.reason, "disabled");

  const killed = planPresenceHeatTick({
    config: { ...cfg(), enabled: true },
    runtime: emptyPresenceHeatRuntime(),
    people: people(["members/hugo", true]),
    now,
    envAllowed: false,
  });
  assert.equal(killed.action, "skip");
  assert.equal(killed.reason, "env_kill_switch");
});

test("manual override pauses for 60 minutes", () => {
  const config = { ...cfg(), enabled: true, overridePauseMinutes: 60 };
  const now = new Date("2026-12-07T18:00:00.000Z");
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
  // Already applied same bucket/target → noop after override expires.
  assert.equal(after.action, "noop");
});

test("live Nest drift starts override", () => {
  const config = { ...cfg(), enabled: true };
  const now = new Date("2026-12-07T18:00:00.000Z");
  const runtime = withSuccessfulApply(emptyPresenceHeatRuntime(), "just_hugo", 66, now);
  const decision = planPresenceHeatTick({
    config,
    runtime,
    people: people(["members/hugo", true]),
    now: new Date(now.getTime() + 60_000),
    envAllowed: true,
    liveNest: { mode: "HEAT", targetF: 72, online: true, eco: false },
  });
  assert.equal(decision.action, "skip");
  assert.equal(decision.reason, "manual_override_detected");
  assert.ok(decision.runtime.overrideUntil);
});

test("eco and offline skip without clearing Eco", () => {
  const config = { ...cfg(), enabled: true };
  const now = new Date("2026-12-07T18:00:00.000Z");
  const runtime = emptyPresenceHeatRuntime();
  // Force quiet already elapsed by pre-pending.
  runtime.pendingBucket = "nobody_home";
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

test("nestLooksManuallyChanged epsilon", () => {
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
});

test("quietRemainingMs and labels", () => {
  const now = new Date("2026-12-07T18:15:00.000Z");
  const remaining = quietRemainingMs(
    {
      pendingBucket: "just_hugo",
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

test("store normalize defaults enabled false and soft 55–72", () => {
  const stored = normalizeStoredPresenceHeat({});
  assert.equal(stored.config.enabled, false);
  assert.equal(stored.config.quietPeriodMinutes, 15);
  assert.equal(stored.config.overridePauseMinutes, 60);
  assert.equal(stored.config.softMinF, 55);
  assert.equal(stored.config.softMaxF, 72);
  assert.equal(stored.config.rules.just_hugo.targetF, 66);
});
