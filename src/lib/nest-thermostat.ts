/**
 * Pure Nest thermostat helpers (no I/O, no path aliases) so they can be unit tested with
 * `node --test`. SDM works in Celsius; the board and family speak Fahrenheit.
 */

export const THERMOSTAT_MODES = ["HEAT", "COOL", "HEATCOOL", "OFF"] as const;
export type ThermostatMode = (typeof THERMOSTAT_MODES)[number];

/** Nest app limits are roughly 9–32 °C; keep a tighter family-safe window. */
export const MIN_SETPOINT_F = 50;
export const MAX_SETPOINT_F = 90;
/** Minimum gap between heat and cool targets in heat-cool (range) mode. */
export const MIN_RANGE_GAP_F = 3;

export type ThermostatDeviceLike = {
  name?: string;
  type?: string;
  traits?: Record<string, unknown>;
  parentRelations?: Array<{ parent?: string; displayName?: string }>;
};

export type ThermostatState = {
  /** Last path segment of the SDM device name (safe to pass back to the API). */
  id: string;
  /** Full SDM resource name: enterprises/<project>/devices/<id>. */
  name: string;
  label: string;
  online: boolean;
  mode: ThermostatMode | null;
  availableModes: ThermostatMode[];
  eco: boolean;
  hvacStatus: "HEATING" | "COOLING" | "OFF" | null;
  ambientF: number | null;
  humidity: number | null;
  /** Active single target for HEAT / COOL. */
  targetF: number | null;
  heatF: number | null;
  coolF: number | null;
  minF: number;
  maxF: number;
};

export type ThermostatCommand = {
  command: string;
  params: Record<string, unknown>;
};

export type ThermostatChangeRequest = {
  mode?: unknown;
  targetF?: unknown;
  heatF?: unknown;
  coolF?: unknown;
  /** Unit of the temperature fields. Defaults to F. */
  unit?: unknown;
};

export class ThermostatError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(code: string, message: string, status = 400) {
    super(message);
    this.name = "ThermostatError";
    this.code = code;
    this.status = status;
  }
}

export function cToF(c: number): number {
  return c * (9 / 5) + 32;
}

export function fToC(f: number): number {
  return (f - 32) * (5 / 9);
}

/** °F → °C rounded to 2 decimals (Nest snaps to its own step). */
export function fToSdmCelsius(f: number): number {
  return Math.round(fToC(f) * 100) / 100;
}

const TRAIT = {
  info: "sdm.devices.traits.Info",
  temperature: "sdm.devices.traits.Temperature",
  humidity: "sdm.devices.traits.Humidity",
  mode: "sdm.devices.traits.ThermostatMode",
  eco: "sdm.devices.traits.ThermostatEco",
  hvac: "sdm.devices.traits.ThermostatHvac",
  setpoint: "sdm.devices.traits.ThermostatTemperatureSetpoint",
  connectivity: "sdm.devices.traits.Connectivity",
} as const;

export const SDM_COMMANDS = {
  setMode: "sdm.devices.commands.ThermostatMode.SetMode",
  setHeat: "sdm.devices.commands.ThermostatTemperatureSetpoint.SetHeat",
  setCool: "sdm.devices.commands.ThermostatTemperatureSetpoint.SetCool",
  setRange: "sdm.devices.commands.ThermostatTemperatureSetpoint.SetRange",
} as const;

function trait(d: ThermostatDeviceLike, key: string): Record<string, unknown> | undefined {
  const t = d.traits?.[key];
  return t && typeof t === "object" ? (t as Record<string, unknown>) : undefined;
}

function finiteNumber(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}

function wholeF(c: unknown): number | null {
  const n = finiteNumber(c);
  return n === null ? null : Math.round(cToF(n));
}

export function isThermostatDevice(d: ThermostatDeviceLike): boolean {
  return Boolean(trait(d, TRAIT.mode)) || d.type === "sdm.devices.types.THERMOSTAT";
}

export function normalizeMode(input: unknown): ThermostatMode | null {
  if (typeof input !== "string") return null;
  const key = input.trim().toUpperCase().replace(/[\s_-]+/g, "");
  if (key === "HEAT" || key === "HEATING") return "HEAT";
  if (key === "COOL" || key === "COOLING") return "COOL";
  if (key === "HEATCOOL" || key === "AUTO" || key === "RANGE") return "HEATCOOL";
  if (key === "OFF") return "OFF";
  return null;
}

export function modeLabel(mode: ThermostatMode): string {
  switch (mode) {
    case "HEAT":
      return "Heat";
    case "COOL":
      return "Cool";
    case "HEATCOOL":
      return "Heat·Cool";
    case "OFF":
      return "Off";
  }
}

/**
 * Heat setpoint to log for Indoor charts: HEAT target, or HEATCOOL heat floor.
 * Null when the thermostat is not in a heating-capable mode.
 */
export function heatSetpointFromThermostat(t: {
  mode: string | null;
  targetF: number | null;
  heatF: number | null;
}): number | null {
  if (t.mode === "HEAT") {
    return typeof t.targetF === "number" && Number.isFinite(t.targetF)
      ? Math.round(t.targetF)
      : typeof t.heatF === "number" && Number.isFinite(t.heatF)
        ? Math.round(t.heatF)
        : null;
  }
  if (t.mode === "HEATCOOL") {
    return typeof t.heatF === "number" && Number.isFinite(t.heatF)
      ? Math.round(t.heatF)
      : null;
  }
  return null;
}

export function thermostatLabel(d: ThermostatDeviceLike): string {
  const custom = (trait(d, TRAIT.info)?.customName as string | undefined)?.trim();
  if (custom) return custom;
  const room = d.parentRelations?.find((r) => r.displayName?.trim())?.displayName?.trim();
  return room || "Thermostat";
}

export function summarizeThermostat(d: ThermostatDeviceLike): ThermostatState {
  const name = d.name ?? "";
  const modeTrait = trait(d, TRAIT.mode);
  const modeRaw = normalizeMode(modeTrait?.mode);
  const availableRaw = Array.isArray(modeTrait?.availableModes) ? modeTrait.availableModes : [];
  const availableModes = availableRaw
    .map((m) => normalizeMode(m))
    .filter((m): m is ThermostatMode => m !== null);
  const eco = trait(d, TRAIT.eco);
  const hvac = trait(d, TRAIT.hvac)?.status;
  const sp = trait(d, TRAIT.setpoint);
  const heatF = wholeF(sp?.heatCelsius);
  const coolF = wholeF(sp?.coolCelsius);
  const connectivity = trait(d, TRAIT.connectivity)?.status;
  const humidity = finiteNumber(trait(d, TRAIT.humidity)?.ambientHumidityPercent);
  const ambient = finiteNumber(trait(d, TRAIT.temperature)?.ambientTemperatureCelsius);

  let targetF: number | null = null;
  if (modeRaw === "HEAT") targetF = heatF;
  else if (modeRaw === "COOL") targetF = coolF;

  return {
    id: name.split("/").pop() ?? name,
    name,
    label: thermostatLabel(d),
    online: connectivity === undefined || connectivity === "ONLINE",
    mode: modeRaw,
    availableModes,
    eco: eco?.mode === "MANUAL_ECO",
    hvacStatus: hvac === "HEATING" || hvac === "COOLING" || hvac === "OFF" ? hvac : null,
    ambientF: ambient === null ? null : Math.round(cToF(ambient) * 10) / 10,
    humidity: humidity === null ? null : Math.round(humidity),
    targetF,
    heatF,
    coolF,
    minF: MIN_SETPOINT_F,
    maxF: MAX_SETPOINT_F,
  };
}

export function listThermostats(devices: ThermostatDeviceLike[]): ThermostatState[] {
  return devices.filter(isThermostatDevice).map(summarizeThermostat);
}

function squash(s: string): string {
  return s
    .toLowerCase()
    .replace(/\b(the|thermostat|nest|my)\b/g, " ")
    .replace(/[^a-z0-9]+/g, "");
}

/**
 * Pick a thermostat by id, full SDM name, or spoken label ("downstairs").
 * With no selector, only a single thermostat is unambiguous.
 */
export function resolveThermostat(
  list: ThermostatState[],
  selector?: string | null,
): ThermostatState {
  if (list.length === 0) {
    throw new ThermostatError("no_thermostat", "No Nest thermostat found on this account.", 404);
  }
  const sel = selector?.trim();
  if (!sel) {
    if (list.length === 1) return list[0];
    throw new ThermostatError(
      "ambiguous_device",
      `Several thermostats found; choose one: ${list.map((t) => t.label).join(", ")}.`,
      400,
    );
  }
  const exact = list.find((t) => t.id === sel || t.name === sel);
  if (exact) return exact;
  const want = squash(sel);
  if (want) {
    const hits = list.filter((t) => {
      const have = squash(t.label);
      return have === want || have.includes(want) || want.includes(have);
    });
    if (hits.length === 1) return hits[0];
    if (hits.length > 1) {
      throw new ThermostatError(
        "ambiguous_device",
        `"${sel}" matches several thermostats: ${hits.map((t) => t.label).join(", ")}.`,
        400,
      );
    }
  }
  throw new ThermostatError(
    "unknown_device",
    `No thermostat named "${sel}". Available: ${list.map((t) => t.label).join(", ")}.`,
    404,
  );
}

function parseTemperatureF(value: unknown, unit: "F" | "C", field: string): number {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  if (typeof n !== "number" || !Number.isFinite(n)) {
    throw new ThermostatError("invalid_temperature", `${field} must be a number.`);
  }
  const f = unit === "C" ? cToF(n) : n;
  const rounded = Math.round(f);
  if (rounded < MIN_SETPOINT_F || rounded > MAX_SETPOINT_F) {
    throw new ThermostatError(
      "out_of_range",
      `${field} ${Math.round(n)}°${unit} is outside the allowed ${MIN_SETPOINT_F}–${MAX_SETPOINT_F}°F range.`,
    );
  }
  return rounded;
}

function parseUnit(unit: unknown): "F" | "C" {
  if (unit === undefined || unit === null || unit === "") return "F";
  const u = String(unit).trim().toUpperCase();
  if (u === "F" || u === "C") return u;
  throw new ThermostatError("invalid_unit", 'unit must be "F" or "C".');
}

export type ThermostatPlan = {
  /** Empty when the mode is already right and no setpoint was requested. */
  commands: ThermostatCommand[];
  /** Mode and targets the thermostat should end up with. */
  expected: { mode: ThermostatMode; targetF?: number; heatF?: number; coolF?: number };
};

/**
 * Validate a request against the device's current state and build the SDM command list.
 * Mode changes run first, so a combined request ("heat to 70") uses the new mode.
 */
export function planThermostatChange(
  state: ThermostatState,
  req: ThermostatChangeRequest,
): ThermostatPlan {
  const hasMode = req.mode !== undefined && req.mode !== null && req.mode !== "";
  const hasTarget = req.targetF !== undefined && req.targetF !== null;
  const hasHeat = req.heatF !== undefined && req.heatF !== null;
  const hasCool = req.coolF !== undefined && req.coolF !== null;
  if (!hasMode && !hasTarget && !hasHeat && !hasCool) {
    throw new ThermostatError("nothing_to_do", "Provide a mode and/or a target temperature.");
  }
  if (hasTarget && (hasHeat || hasCool)) {
    throw new ThermostatError(
      "conflicting_targets",
      "Use targetF for heat or cool, or heatF/coolF for heat-cool — not both.",
    );
  }
  if (!state.online) {
    throw new ThermostatError("offline", `${state.label} is offline.`, 409);
  }
  if (state.eco) {
    throw new ThermostatError(
      "eco_mode",
      `${state.label} is in Eco mode, which locks the temperature and mode. Turn Eco off on the thermostat or in the Google Home / Nest app first.`,
      409,
    );
  }

  const unit = parseUnit(req.unit);
  let mode = state.mode;
  const commands: ThermostatCommand[] = [];

  if (hasMode) {
    const wanted = normalizeMode(req.mode);
    if (!wanted) {
      throw new ThermostatError(
        "invalid_mode",
        `mode must be one of heat, cool, heat-cool, off (got ${JSON.stringify(req.mode)}).`,
      );
    }
    if (state.availableModes.length > 0 && !state.availableModes.includes(wanted)) {
      throw new ThermostatError(
        "unsupported_mode",
        `${state.label} does not support ${modeLabel(wanted)}. Available: ${state.availableModes
          .map(modeLabel)
          .join(", ")}.`,
      );
    }
    if (wanted !== state.mode) {
      commands.push({ command: SDM_COMMANDS.setMode, params: { mode: wanted } });
    }
    mode = wanted;
  }

  const expected: ThermostatPlan["expected"] = { mode: mode ?? "OFF" };

  if (hasTarget || hasHeat || hasCool) {
    if (mode === null) {
      throw new ThermostatError("unknown_mode", `${state.label} did not report its mode.`, 502);
    }
    if (mode === "OFF") {
      throw new ThermostatError(
        "mode_off",
        `${state.label} is off. Switch to heat, cool, or heat-cool before setting a temperature.`,
        409,
      );
    }
    if (mode === "HEAT" || mode === "COOL") {
      if (hasHeat || hasCool) {
        throw new ThermostatError(
          "invalid_target",
          `${modeLabel(mode)} mode takes a single target (targetF), not heatF/coolF.`,
        );
      }
      const f = parseTemperatureF(req.targetF, unit, "targetF");
      const c = fToSdmCelsius(f);
      commands.push(
        mode === "HEAT"
          ? { command: SDM_COMMANDS.setHeat, params: { heatCelsius: c } }
          : { command: SDM_COMMANDS.setCool, params: { coolCelsius: c } },
      );
      expected.targetF = f;
    } else {
      if (hasTarget) {
        throw new ThermostatError(
          "invalid_target",
          "Heat-cool mode needs both heatF and coolF (low and high targets).",
        );
      }
      const heat = hasHeat
        ? parseTemperatureF(req.heatF, unit, "heatF")
        : state.heatF;
      const cool = hasCool
        ? parseTemperatureF(req.coolF, unit, "coolF")
        : state.coolF;
      if (heat === null || cool === null) {
        throw new ThermostatError(
          "invalid_target",
          "Heat-cool mode needs both heatF and coolF; the current range is unknown.",
        );
      }
      if (cool - heat < MIN_RANGE_GAP_F) {
        throw new ThermostatError(
          "range_too_narrow",
          `Cool target (${cool}°F) must be at least ${MIN_RANGE_GAP_F}°F above heat target (${heat}°F).`,
        );
      }
      commands.push({
        command: SDM_COMMANDS.setRange,
        params: { heatCelsius: fToSdmCelsius(heat), coolCelsius: fToSdmCelsius(cool) },
      });
      expected.heatF = heat;
      expected.coolF = cool;
    }
  }

  return { commands, expected };
}

/** Map an SDM HTTP failure to a status + family-readable message. */
export function mapSdmCommandError(
  status: number,
  sdmMessage: string | null | undefined,
): ThermostatError {
  const detail = sdmMessage?.trim() ? ` (${sdmMessage.trim()})` : "";
  if (status === 401) {
    return new ThermostatError("link_expired", "Google link expired. Re-link Google.", 401);
  }
  if (status === 403) {
    return new ThermostatError(
      "forbidden",
      `Nest refused the command. Re-link Google and authorize Nest devices with control access${detail}.`,
      403,
    );
  }
  if (status === 404) {
    return new ThermostatError("device_not_found", `Thermostat not found${detail}.`, 404);
  }
  if (status === 429) {
    return new ThermostatError("rate_limited", "Nest is rate limiting commands; try again in a minute.", 429);
  }
  if (status === 400 || status === 409) {
    return new ThermostatError(
      "rejected",
      `Nest rejected the change${detail || ". It may be in Eco mode or the value is outside its limits."}`,
      409,
    );
  }
  return new ThermostatError("upstream_error", `Nest command failed (${status})${detail}.`, 502);
}

/** Optimistic state after a successful plan (SDM reads can lag a few seconds). */
export function applyPlanToState(state: ThermostatState, plan: ThermostatPlan): ThermostatState {
  const { mode, targetF, heatF, coolF } = plan.expected;
  const next: ThermostatState = { ...state, mode };
  if (mode === "OFF") {
    next.targetF = null;
  } else if (mode === "HEAT") {
    next.heatF = targetF ?? state.heatF;
    next.targetF = next.heatF;
  } else if (mode === "COOL") {
    next.coolF = targetF ?? state.coolF;
    next.targetF = next.coolF;
  } else {
    next.heatF = heatF ?? state.heatF;
    next.coolF = coolF ?? state.coolF;
    next.targetF = null;
  }
  return next;
}
