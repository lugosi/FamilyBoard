// node --test scripts/nest-presence-heat-chat-clip.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_HEAT_RULES,
  formatPresenceHeatClock,
  formatPresenceHeatRulesSummary,
  isPresenceHeatRulesAttachment,
  parsePresenceHeatToolSetArgs,
  presenceHeatRulesToChatAttachment,
} from "../src/lib/nest-presence-heat-format.ts";
import { attachmentsToPrompt } from "../src/lib/tabular.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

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
  assert.match(a.text, /nightEmptyTargetF \(house empty \/ night_empty\): 60°F/);
  assert.match(a.text, /just_hugo: 66°F/);
  assert.match(a.text, /nest_presence_heat action=set/);
  assert.match(a.text, /nightEmptyTargetF=58/);
  assert.equal(isPresenceHeatRulesAttachment(a), true);
  assert.match(attachmentsToPrompt([a]), /Attached presence-heat rules/);
});

test("parsePresenceHeatToolSetArgs accepts night_empty alias and nested rules", () => {
  const aliased = parsePresenceHeatToolSetArgs({
    action: "set",
    night_empty: 58,
    night_home: 63,
  });
  assert.deepEqual(aliased.recognizedKeys.sort(), ["night_empty", "night_home"]);
  assert.equal(aliased.patch.nightEmptyTargetF, 58);
  assert.equal(aliased.patch.nightHomeTargetF, 63);

  const camel = parsePresenceHeatToolSetArgs({ nightEmptyTargetF: 59 });
  assert.equal(camel.patch.nightEmptyTargetF, 59);

  const nested = parsePresenceHeatToolSetArgs({
    rules: { just_hugo: 65, nobody_home: { targetF: 61 } },
  });
  assert.equal(nested.patch.rules?.just_hugo, 65);
  assert.equal(nested.patch.rules?.nobody_home, 61);

  const empty = parsePresenceHeatToolSetArgs({ action: "set", nonsense: 1 });
  assert.equal(empty.recognizedKeys.length, 0);
});

test("nest_presence_heat is registered outside ready.nest gate", () => {
  // Avoid importing agent-device-tools (extensionless Nest/Hue graph) under node --test.
  const here = path.dirname(fileURLToPath(import.meta.url));
  const src = readFileSync(
    path.join(here, "../src/lib/agent-device-tools.ts"),
    "utf8",
  );
  const nestGate = src.indexOf("if (ready.nest)");
  const thermostat = src.indexOf('name: "nest_thermostat"');
  const alwaysComment = src.indexOf("Nest SDM is not required to edit them");
  const heatTool = src.indexOf('name: "nest_presence_heat"');
  assert.ok(nestGate > 0 && thermostat > nestGate);
  assert.ok(alwaysComment > thermostat);
  assert.ok(heatTool > alwaysComment);
  // Gate closes before the always-on presence-heat push.
  assert.match(src.slice(thermostat, alwaysComment), /\n  \}\n/);
  assert.match(src.slice(alwaysComment, heatTool + 40), /tools\.push/);
});
