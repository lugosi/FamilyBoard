import assert from "node:assert/strict";
import { test } from "node:test";
import {
  SDM_COMMANDS,
  ThermostatError,
  applyPlanToState,
  fToSdmCelsius,
  heatSetpointFromThermostat,
  listThermostats,
  mapSdmCommandError,
  normalizeMode,
  planThermostatChange,
  resolveThermostat,
  summarizeThermostat,
} from "../src/lib/nest-thermostat.ts";

function device(over = {}) {
  const { traits, ...rest } = over;
  return {
    name: "enterprises/p1/devices/dev-a",
    type: "sdm.devices.types.THERMOSTAT",
    parentRelations: [{ parent: "enterprises/p1/structures/s/rooms/r", displayName: "Downstairs" }],
    traits: {
      "sdm.devices.traits.Info": { customName: "" },
      "sdm.devices.traits.Temperature": { ambientTemperatureCelsius: 20.5 },
      "sdm.devices.traits.Humidity": { ambientHumidityPercent: 41.6 },
      "sdm.devices.traits.Connectivity": { status: "ONLINE" },
      "sdm.devices.traits.ThermostatMode": {
        mode: "HEAT",
        availableModes: ["HEAT", "COOL", "HEATCOOL", "OFF"],
      },
      "sdm.devices.traits.ThermostatEco": { mode: "OFF", availableModes: ["OFF", "MANUAL_ECO"] },
      "sdm.devices.traits.ThermostatHvac": { status: "HEATING" },
      "sdm.devices.traits.ThermostatTemperatureSetpoint": {
        heatCelsius: 21.11,
        coolCelsius: 25.56,
      },
      ...traits,
    },
    ...rest,
  };
}

const state = (over) => summarizeThermostat(device(over));

test("Fahrenheit to SDM Celsius conversion", () => {
  assert.equal(fToSdmCelsius(70), 21.11);
  assert.equal(fToSdmCelsius(32), 0);
  assert.equal(fToSdmCelsius(68), 20);
});

test("normalizeMode accepts spoken and API spellings", () => {
  assert.equal(normalizeMode("heat"), "HEAT");
  assert.equal(normalizeMode("Heat-Cool"), "HEATCOOL");
  assert.equal(normalizeMode("heat_cool"), "HEATCOOL");
  assert.equal(normalizeMode("HEATCOOL"), "HEATCOOL");
  assert.equal(normalizeMode("off"), "OFF");
  assert.equal(normalizeMode("turbo"), null);
  assert.equal(normalizeMode(5), null);
});

test("summarizeThermostat reads mode, targets, eco, and room label", () => {
  const s = state();
  assert.equal(s.id, "dev-a");
  assert.equal(s.label, "Downstairs");
  assert.equal(s.mode, "HEAT");
  assert.equal(s.targetF, 70);
  assert.equal(s.heatF, 70);
  assert.equal(s.coolF, 78);
  assert.equal(s.ambientF, 68.9);
  assert.equal(s.humidity, 42);
  assert.equal(s.hvacStatus, "HEATING");
  assert.equal(s.eco, false);
  assert.deepEqual(s.availableModes, ["HEAT", "COOL", "HEATCOOL", "OFF"]);
  const eco = state({
    traits: { "sdm.devices.traits.ThermostatEco": { mode: "MANUAL_ECO" } },
  });
  assert.equal(eco.eco, true);
});

test("listThermostats skips non-thermostat devices", () => {
  const cam = { name: "enterprises/p1/devices/cam", type: "sdm.devices.types.CAMERA", traits: {} };
  assert.equal(listThermostats([cam, device()]).length, 1);
});

test("heat target builds a SetHeat command in Celsius", () => {
  const plan = planThermostatChange(state(), { targetF: 72 });
  assert.deepEqual(plan.commands, [
    { command: SDM_COMMANDS.setHeat, params: { heatCelsius: 22.22 } },
  ]);
  assert.equal(plan.expected.targetF, 72);
});

test("cool mode uses SetCool and string numbers are accepted", () => {
  const s = state({ traits: { "sdm.devices.traits.ThermostatMode": { mode: "COOL", availableModes: ["COOL", "OFF"] } } });
  const plan = planThermostatChange(s, { targetF: "75" });
  assert.equal(plan.commands[0].command, SDM_COMMANDS.setCool);
  assert.equal(plan.commands[0].params.coolCelsius, 23.89);
});

test("mode switch runs before the setpoint and uses the new mode", () => {
  const plan = planThermostatChange(state(), { mode: "cool", targetF: 74 });
  assert.deepEqual(
    plan.commands.map((c) => c.command),
    [SDM_COMMANDS.setMode, SDM_COMMANDS.setCool],
  );
  assert.deepEqual(plan.commands[0].params, { mode: "COOL" });
});

test("heat-cool builds SetRange and enforces the minimum gap", () => {
  const s = state({
    traits: { "sdm.devices.traits.ThermostatMode": { mode: "HEATCOOL", availableModes: ["HEATCOOL", "OFF"] } },
  });
  const plan = planThermostatChange(s, { heatF: 68, coolF: 76 });
  assert.equal(plan.commands[0].command, SDM_COMMANDS.setRange);
  assert.deepEqual(plan.commands[0].params, { heatCelsius: 20, coolCelsius: 24.44 });
  assert.throws(
    () => planThermostatChange(s, { heatF: 70, coolF: 72 }),
    (e) => e instanceof ThermostatError && e.code === "range_too_narrow",
  );
  // Missing side falls back to the current setpoint.
  const half = planThermostatChange(s, { heatF: 66 });
  assert.equal(half.expected.coolF, 78);
});

test("out-of-range, non-numeric, and wrong-shape targets are rejected", () => {
  for (const bad of [49, 91, 500, "hot", NaN]) {
    assert.throws(
      () => planThermostatChange(state(), { targetF: bad }),
      (e) => e instanceof ThermostatError && ["out_of_range", "invalid_temperature"].includes(e.code),
      String(bad),
    );
  }
  assert.throws(
    () => planThermostatChange(state(), { heatF: 68, coolF: 74 }),
    (e) => e.code === "invalid_target",
  );
  assert.throws(
    () => planThermostatChange(state(), { targetF: 70, heatF: 68 }),
    (e) => e.code === "conflicting_targets",
  );
  assert.throws(() => planThermostatChange(state(), {}), (e) => e.code === "nothing_to_do");
});

test("Celsius input is converted and bounds-checked", () => {
  const plan = planThermostatChange(state(), { targetF: 21, unit: "C" });
  assert.equal(plan.expected.targetF, 70);
  assert.throws(() => planThermostatChange(state(), { targetF: 40, unit: "C" }), (e) => e.code === "out_of_range");
  assert.throws(() => planThermostatChange(state(), { targetF: 70, unit: "K" }), (e) => e.code === "invalid_unit");
});

test("unsupported and invalid modes are rejected", () => {
  const heatOnly = state({
    traits: { "sdm.devices.traits.ThermostatMode": { mode: "HEAT", availableModes: ["HEAT", "OFF"] } },
  });
  assert.throws(() => planThermostatChange(heatOnly, { mode: "cool" }), (e) => e.code === "unsupported_mode");
  assert.throws(() => planThermostatChange(state(), { mode: "turbo" }), (e) => e.code === "invalid_mode");
});

test("setting a temperature while off is refused, but off then heat+target works", () => {
  const off = state({
    traits: { "sdm.devices.traits.ThermostatMode": { mode: "OFF", availableModes: ["HEAT", "OFF"] } },
  });
  assert.throws(() => planThermostatChange(off, { targetF: 70 }), (e) => e.code === "mode_off" && e.status === 409);
  const plan = planThermostatChange(off, { mode: "heat", targetF: 70 });
  assert.equal(plan.commands.length, 2);
});

test("eco mode and offline devices block changes with clear errors", () => {
  const eco = state({ traits: { "sdm.devices.traits.ThermostatEco": { mode: "MANUAL_ECO" } } });
  assert.throws(
    () => planThermostatChange(eco, { targetF: 70 }),
    (e) => e.code === "eco_mode" && e.status === 409 && /Eco/.test(e.message),
  );
  assert.throws(() => planThermostatChange(eco, { mode: "off" }), (e) => e.code === "eco_mode");
  const offline = state({ traits: { "sdm.devices.traits.Connectivity": { status: "OFFLINE" } } });
  assert.throws(() => planThermostatChange(offline, { targetF: 70 }), (e) => e.code === "offline");
});

test("already-in-mode request with no setpoint plans no commands", () => {
  const plan = planThermostatChange(state(), { mode: "heat" });
  assert.equal(plan.commands.length, 0);
});

test("resolveThermostat matches spoken names, ids, and rejects ambiguity", () => {
  const up = summarizeThermostat(
    device({
      name: "enterprises/p1/devices/dev-b",
      parentRelations: [{ displayName: "Upstairs" }],
    }),
  );
  const down = state();
  const list = [down, up];
  assert.equal(resolveThermostat(list, "the downstairs thermostat").id, "dev-a");
  assert.equal(resolveThermostat(list, "UPSTAIRS").id, "dev-b");
  assert.equal(resolveThermostat(list, "dev-b").id, "dev-b");
  assert.equal(resolveThermostat(list, "enterprises/p1/devices/dev-a").id, "dev-a");
  assert.throws(() => resolveThermostat(list, null), (e) => e.code === "ambiguous_device");
  assert.throws(() => resolveThermostat(list, "garage"), (e) => e.code === "unknown_device" && e.status === 404);
  assert.throws(() => resolveThermostat([], "x"), (e) => e.code === "no_thermostat");
  assert.equal(resolveThermostat([down], null).id, "dev-a");
});

test("applyPlanToState reflects the new mode and targets", () => {
  const s = state();
  const next = applyPlanToState(s, planThermostatChange(s, { mode: "cool", targetF: 74 }));
  assert.equal(next.mode, "COOL");
  assert.equal(next.targetF, 74);
  assert.equal(next.coolF, 74);
  const off = applyPlanToState(s, planThermostatChange(s, { mode: "off" }));
  assert.equal(off.targetF, null);
});

test("SDM errors map to clear statuses", () => {
  assert.equal(mapSdmCommandError(401).status, 401);
  assert.equal(mapSdmCommandError(403, "denied").status, 403);
  assert.equal(mapSdmCommandError(429).status, 429);
  assert.equal(mapSdmCommandError(400, "bad").status, 409);
  assert.equal(mapSdmCommandError(500).status, 502);
});

test("heatSetpointFromThermostat logs HEAT / HEATCOOL only", () => {
  assert.equal(
    heatSetpointFromThermostat({ mode: "HEAT", targetF: 68.4, heatF: 66 }),
    68,
  );
  assert.equal(
    heatSetpointFromThermostat({ mode: "HEAT", targetF: null, heatF: 67.2 }),
    67,
  );
  assert.equal(
    heatSetpointFromThermostat({ mode: "HEATCOOL", targetF: 70, heatF: 64.6 }),
    65,
  );
  assert.equal(
    heatSetpointFromThermostat({ mode: "COOL", targetF: 72, heatF: 60 }),
    null,
  );
  assert.equal(
    heatSetpointFromThermostat({ mode: "OFF", targetF: null, heatF: null }),
    null,
  );
});
