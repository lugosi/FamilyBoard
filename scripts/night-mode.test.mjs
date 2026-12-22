import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_NIGHT_WINDOW,
  forecastDateKey,
  isNightAt,
} from "../src/lib/weather.ts";

const sunrise = "2026-11-29T06:55";
const sunset = "2026-11-29T16:52";
const at = (hour, minute) => new Date(2026, 10, 29, hour, minute, 0);

test("default schedule is night at 10:30pm and day at 9:30pm", () => {
  assert.equal(isNightAt(at(22, 30), sunrise, sunset), true);
  assert.equal(isNightAt(at(21, 30), sunrise, sunset), false);
});

test("tomorrow's sunset does not postpone night past 10pm", () => {
  assert.equal(isNightAt(at(22, 30), "2026-11-30T06:55", "2026-11-30T16:52"), true);
  assert.equal(isNightAt(at(21, 30), "2026-11-30T06:55", "2026-11-30T16:52"), false);
});

test("early morning stays night until the earlier of sunrise and 7am", () => {
  assert.equal(isNightAt(at(6, 30), sunrise, sunset), true);
  assert.equal(isNightAt(at(7, 10), sunrise, sunset), false);
});

test("sunset rule starts when the sun is down", () => {
  const window = { ...DEFAULT_NIGHT_WINDOW, startRule: "sun" };
  assert.equal(isNightAt(at(17, 0), sunrise, sunset, window), true);
  assert.equal(isNightAt(at(16, 0), sunrise, sunset, window), false);
});

test("forecast date follows the weather timezone", () => {
  const instant = new Date("2026-11-30T06:30:00Z");
  assert.equal(forecastDateKey(instant, "America/Los_Angeles"), "2026-11-29");
  assert.equal(forecastDateKey(instant, "UTC"), "2026-11-30");
});

test("naive Pacific sunset is night after 4:52pm Pacific even on a UTC clock", () => {
  const window = { ...DEFAULT_NIGHT_WINDOW, startRule: "sun" };
  const afterSunsetUtc = new Date("2026-11-30T01:00:00Z"); // 5:00pm PST Nov 29
  const beforeSunsetUtc = new Date("2026-11-30T00:30:00Z"); // 4:30pm PST Nov 29
  assert.equal(
    isNightAt(
      afterSunsetUtc,
      sunrise,
      sunset,
      window,
      "America/Los_Angeles",
    ),
    true,
  );
  assert.equal(
    isNightAt(
      beforeSunsetUtc,
      sunrise,
      sunset,
      window,
      "America/Los_Angeles",
    ),
    false,
  );
});
