import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildHueActionPlan,
  hueBriToPercent,
  HUE_THEMES,
  parseHueBrightnessPercent,
  percentToHueBri,
} from "../src/lib/hue-action.ts";

test("percentToHueBri maps 1-100 percent onto Hue bri 1-254", () => {
  assert.equal(percentToHueBri(100), 254);
  assert.equal(percentToHueBri(80), 203);
  assert.equal(percentToHueBri(40), 102);
  assert.equal(percentToHueBri(50), 127);
  assert.equal(percentToHueBri(1), 3);
  assert.equal(percentToHueBri(0.1), 1);
});

test("hueBriToPercent round-trips and never reports 0 for a lit bulb", () => {
  assert.equal(hueBriToPercent(254), 100);
  assert.equal(hueBriToPercent(102), 40);
  assert.equal(hueBriToPercent(1), 1);
  assert.equal(hueBriToPercent(0), 0);
  for (let p = 1; p <= 100; p++) assert.equal(hueBriToPercent(percentToHueBri(p)), p);
});

test("parseHueBrightnessPercent accepts numbers and percent strings", () => {
  assert.equal(parseHueBrightnessPercent(40), 40);
  assert.equal(parseHueBrightnessPercent("40"), 40);
  assert.equal(parseHueBrightnessPercent(" 40 % "), 40);
  assert.equal(parseHueBrightnessPercent("62.6%"), 63);
  assert.equal(parseHueBrightnessPercent(0), 0);
  assert.equal(parseHueBrightnessPercent(100), 100);
  assert.equal(parseHueBrightnessPercent(undefined), undefined);
  assert.equal(parseHueBrightnessPercent(null), undefined);
  assert.equal(parseHueBrightnessPercent(""), undefined);
});

test("parseHueBrightnessPercent rejects bad input with clear errors", () => {
  assert.throws(() => parseHueBrightnessPercent(101), /between 0 and 100/);
  assert.throws(() => parseHueBrightnessPercent(-1), /between 0 and 100/);
  assert.throws(() => parseHueBrightnessPercent("150%"), /between 0 and 100/);
  assert.throws(() => parseHueBrightnessPercent(Number.NaN), /between 0 and 100/);
  assert.throws(() => parseHueBrightnessPercent("dim"), /0 to 100/);
  assert.throws(() => parseHueBrightnessPercent(true), /0 to 100/);
  assert.throws(() => parseHueBrightnessPercent({}), /0 to 100/);
});

test("buildHueActionPlan sends on + bri for a brightness percent", () => {
  const plan = buildHueActionPlan({ brightness: 40 });
  assert.deepEqual(plan.payload, { on: true, bri: 102 });
  assert.equal(plan.on, true);
  assert.equal(plan.brightness, 40);
  assert.deepEqual(buildHueActionPlan({ brightness: "80%", on: true }).payload, {
    on: true,
    bri: 203,
  });
});

test("buildHueActionPlan treats 0 percent as off", () => {
  const plan = buildHueActionPlan({ brightness: 0 });
  assert.deepEqual(plan.payload, { on: false });
  assert.equal(plan.on, false);
  assert.equal(plan.brightness, 0);
});

test("buildHueActionPlan keeps on/off and presets working", () => {
  assert.deepEqual(buildHueActionPlan({ on: true }).payload, { on: true });
  assert.deepEqual(buildHueActionPlan({ on: false }).payload, { on: false });
  const relax = buildHueActionPlan({ theme: "Relax" });
  assert.deepEqual(relax.payload, HUE_THEMES.relax);
  assert.equal(relax.theme, "relax");
  assert.equal(relax.on, true);
  assert.equal(relax.brightness, 67);
});

test("buildHueActionPlan lets brightness override a theme's level", () => {
  const plan = buildHueActionPlan({ theme: "relax", brightness: 30 });
  assert.deepEqual(plan.payload, { on: true, bri: 76, ct: HUE_THEMES.relax.ct });
  assert.equal(plan.theme, "relax");
});

test("buildHueActionPlan validates combinations", () => {
  assert.throws(() => buildHueActionPlan({}), /on\/off, a brightness percent/);
  assert.throws(() => buildHueActionPlan({ theme: "party" }), /Unknown theme/);
  assert.throws(() => buildHueActionPlan({ on: false, brightness: 40 }), /off and set/);
  assert.throws(() => buildHueActionPlan({ on: false, theme: "focus" }), /off and set/);
  assert.throws(() => buildHueActionPlan({ theme: "focus", brightness: 0 }), /turns the room off/);
  assert.throws(() => buildHueActionPlan({ brightness: 120 }), /between 0 and 100/);
  assert.doesNotThrow(() => buildHueActionPlan({ on: false, brightness: 0 }));
});
