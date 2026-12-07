// node --test scripts/nest-presence-heat-chat-clip.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_HEAT_RULES,
  formatPresenceHeatClock,
  formatPresenceHeatRulesSummary,
  isPresenceHeatRulesAttachment,
  presenceHeatRulesToChatAttachment,
} from "../src/lib/nest-presence-heat-format.ts";
import { attachmentsToPrompt } from "../src/lib/tabular.ts";

const sample = {
  enabled: false,
  envKillSwitch: false,
  quietPeriodMinutes: 15,
  overridePauseMinutes: 60,
  softMinF: 55,
  softMaxF: 72,
  nightEnabled: true,
  nightStartHour: 22,
  nightStartMinute: 30,
  nightEndHour: 6,
  nightEndMinute: 30,
  nightHomeTargetF: 64,
  nightEmptyTargetF: 60,
  rules: { ...DEFAULT_HEAT_RULES },
};

test("formatPresenceHeatClock uses 12-hour Pacific face", () => {
  assert.equal(formatPresenceHeatClock(22, 30), "10:30pm");
  assert.equal(formatPresenceHeatClock(6, 30), "6:30am");
  assert.equal(formatPresenceHeatClock(0, 0), "12:00am");
});

test("formatPresenceHeatRulesSummary covers day, night, quiet, soft band", () => {
  const text = formatPresenceHeatRulesSummary(sample);
  assert.match(text, /Presence heat · Off/);
  assert.match(text, /Just Hugo 66°/);
  assert.match(text, /Night 10:30pm–6:30am PT: home 64° · empty 60°/);
  assert.match(text, /Quiet 15 min · Manual pause 60 min · Soft 55–72°F/);
});

test("presenceHeatRulesToChatAttachment is tool-ready", () => {
  const a = presenceHeatRulesToChatAttachment(sample);
  assert.equal(a.kind, "text");
  assert.equal(a.name, "nest/presence-heat-rules");
  assert.match(a.summary, /Presence heat · off/);
  assert.match(a.text, /night_empty \(house empty\): 60°F/);
  assert.match(a.text, /just_hugo \(Just Hugo\): 66°F/);
  assert.match(a.text, /nest_presence_heat action=set/);
  assert.equal(isPresenceHeatRulesAttachment(a), true);
  assert.match(attachmentsToPrompt([a]), /Attached presence-heat rules/);
});
