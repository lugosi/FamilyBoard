import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  BOARD_THEMES,
  DEFAULT_BOARD_SETTINGS,
  DEFAULT_GEMINI_MODEL,
  GEMINI_MODEL_OPTIONS,
  canonicalizeGeminiModelId,
  clampGeminiThinkingLevel,
  geminiThinkingLevelsForModel,
  mergeBoardSettings,
  normalizeBoardSettings,
  parseGeminiThinkingLevel,
  resolveGeminiModelId,
  resolveGeminiThinkingLevelId,
} from "../src/lib/board-settings.ts";

test("default Gemini model is 3.5 flash-lite and listed", () => {
  assert.equal(DEFAULT_GEMINI_MODEL, "gemini-3.5-flash-lite");
  assert.ok(GEMINI_MODEL_OPTIONS.some((m) => m.id === DEFAULT_GEMINI_MODEL));
  assert.ok(GEMINI_MODEL_OPTIONS.some((m) => m.id === "gemini-helium"));
  assert.ok(!GEMINI_MODEL_OPTIONS.some((m) => m.id === "gemini-4-hydrogen"));
});

test("legacy Hydrogen ids map to Helium", () => {
  assert.equal(canonicalizeGeminiModelId("gemini-4-hydrogen"), "gemini-helium");
  assert.equal(
    normalizeBoardSettings({ geminiModel: "gemini-4-hydrogen" }).geminiModel,
    "gemini-helium",
  );
});

test("normalizeBoardSettings falls back to defaults", () => {
  assert.deepEqual(normalizeBoardSettings(null), DEFAULT_BOARD_SETTINGS);
  assert.deepEqual(
    normalizeBoardSettings({ geminiModel: "evil/../model", theme: "nope", nightMode: "yes" }),
    DEFAULT_BOARD_SETTINGS,
  );
});

test("mergeBoardSettings applies valid fields and keeps current on invalid", () => {
  const current = {
    ...DEFAULT_BOARD_SETTINGS,
    geminiModel: "gemini-3.6-flash",
    nightMode: false,
    theme: "forest",
  };
  assert.deepEqual(mergeBoardSettings(current, { nightMode: true }), {
    ...current,
    nightMode: true,
  });
  assert.deepEqual(mergeBoardSettings(current, { theme: "bogus", geminiModel: "x" }), current);
  assert.equal(mergeBoardSettings(current, { geminiModel: null }).geminiModel, null);
  assert.equal(mergeBoardSettings(current, { geminiModel: "" }).geminiModel, null);
  assert.equal(
    mergeBoardSettings(current, { geminiThinkingLevel: "HIGH" }).geminiThinkingLevel,
    "high",
  );
  assert.equal(
    mergeBoardSettings(current, { geminiThinkingLevel: "nope" }).geminiThinkingLevel,
    null,
  );
  assert.equal(
    mergeBoardSettings(
      { ...current, geminiThinkingLevel: "medium" },
      { geminiThinkingLevel: null },
    ).geminiThinkingLevel,
    null,
  );
});

test("older settings files pick up the night schedule defaults", () => {
  const settings = normalizeBoardSettings({ nightMode: false, theme: "ember" });
  assert.equal(settings.nightMode, false);
  assert.equal(settings.theme, "ember");
  assert.equal(settings.nightStartRule, "later");
  assert.equal(settings.nightStartTime, "22:00");
  assert.equal(settings.nightEndRule, "earlier");
  assert.equal(settings.nightEndTime, "07:00");
  assert.equal(
    mergeBoardSettings(settings, { nightStartRule: "sun", nightStartTime: "99:99", nightEndTime: "21:15" })
      .nightStartTime,
    "22:00",
  );
  assert.equal(mergeBoardSettings(settings, { nightEndTime: "21:15" }).nightEndTime, "21:15");
  assert.equal(mergeBoardSettings(settings, { nightStartRule: "noon" }).nightStartRule, "later");
});

test("thinking levels clamp to what the model accepts", () => {
  assert.deepEqual(geminiThinkingLevelsForModel("gemini-3.5-flash-lite"), [
    "minimal",
    "low",
    "medium",
    "high",
  ]);
  assert.deepEqual(geminiThinkingLevelsForModel("gemini-3.8-flash"), [
    "low",
    "medium",
    "high",
  ]);
  assert.deepEqual(geminiThinkingLevelsForModel("gemini-helium"), [
    "minimal",
    "low",
    "medium",
    "high",
    "xhigh",
  ]);
  assert.deepEqual(geminiThinkingLevelsForModel("gemini-2.5-flash"), []);
  assert.equal(clampGeminiThinkingLevel("xhigh", "gemini-3.5-flash-lite"), "high");
  assert.equal(clampGeminiThinkingLevel("minimal", "gemini-3.8-flash"), "low");
  assert.equal(clampGeminiThinkingLevel("high", "gemini-2.5-flash"), null);
  assert.equal(parseGeminiThinkingLevel(" Medium "), "medium");
});

test("resolveGeminiThinkingLevelId: setting beats env, then clamps", () => {
  assert.equal(
    resolveGeminiThinkingLevelId(
      { geminiThinkingLevel: "high" },
      "low",
      "gemini-3.5-flash-lite",
    ),
    "high",
  );
  assert.equal(
    resolveGeminiThinkingLevelId(
      { geminiThinkingLevel: null },
      "medium",
      "gemini-3.5-flash-lite",
    ),
    "medium",
  );
  assert.equal(
    resolveGeminiThinkingLevelId(
      { geminiThinkingLevel: "xhigh" },
      null,
      "gemini-3.5-flash-lite",
    ),
    "high",
  );
  assert.equal(
    resolveGeminiThinkingLevelId(
      { geminiThinkingLevel: null },
      null,
      "gemini-3.5-flash-lite",
    ),
    null,
  );
  assert.equal(
    resolveGeminiThinkingLevelId(
      { geminiThinkingLevel: "high" },
      null,
      "gemini-2.5-flash",
    ),
    null,
  );
});

test("resolveGeminiModelId: setting beats env beats default", () => {
  assert.equal(resolveGeminiModelId({ geminiModel: "gemini-3.8-flash" }, "gemini-helium"), "gemini-3.8-flash");
  assert.equal(resolveGeminiModelId({ geminiModel: null }, " gemini-helium "), "gemini-helium");
  assert.equal(resolveGeminiModelId({ geminiModel: null }, "gemini-4-hydrogen"), "gemini-helium");
  assert.equal(resolveGeminiModelId({ geminiModel: null }, ""), DEFAULT_GEMINI_MODEL);
  assert.equal(resolveGeminiModelId({ geminiModel: null }, undefined), DEFAULT_GEMINI_MODEL);
});

test("every non-default theme has CSS variables in globals.css", () => {
  const css = fs.readFileSync(new URL("../src/app/globals.css", import.meta.url), "utf-8");
  for (const t of BOARD_THEMES) {
    if (t.id === "slate") continue;
    assert.ok(css.includes(`html[data-theme="${t.id}"]`), `missing CSS for theme ${t.id}`);
  }
});
