export const HUE_THEMES = {
  bright: { on: true, bri: 254, ct: 250 },
  relax: { on: true, bri: 170, ct: 367 },
  focus: { on: true, bri: 220, ct: 233 },
  nightlight: { on: true, bri: 25, ct: 447 },
} as const;

export type HueTheme = keyof typeof HUE_THEMES;

export const HUE_BRI_MIN = 1;
export const HUE_BRI_MAX = 254;

export type HueActionPayload = { on: boolean; bri?: number; ct?: number };

/** Map 1-100 percent to Hue bri 1-254. 0 is handled as "off" by the caller. */
export function percentToHueBri(percent: number): number {
  const bri = Math.round((percent / 100) * HUE_BRI_MAX);
  return Math.min(HUE_BRI_MAX, Math.max(HUE_BRI_MIN, bri));
}

export function hueBriToPercent(bri: number): number {
  if (!Number.isFinite(bri) || bri <= 0) return 0;
  return Math.min(100, Math.max(1, Math.round((bri / HUE_BRI_MAX) * 100)));
}

/**
 * Accepts 40, "40", "40%" or " 40 % ". Returns an integer 0-100, or throws a
 * user-facing error. undefined/null/"" mean "not provided".
 */
export function parseHueBrightnessPercent(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  let n: number;
  if (typeof value === "number") {
    n = value;
  } else if (typeof value === "string") {
    const s = value.trim().replace(/%$/, "").trim();
    if (!s) return undefined;
    if (!/^[+-]?\d+(\.\d+)?$/.test(s)) {
      throw new Error(`Brightness must be a percentage from 0 to 100, got “${value}”.`);
    }
    n = Number(s);
  } else {
    throw new Error("Brightness must be a percentage from 0 to 100.");
  }
  if (!Number.isFinite(n) || n < 0 || n > 100) {
    throw new Error(`Brightness must be between 0 and 100 percent, got ${String(value)}.`);
  }
  return Math.round(n);
}

export type HueActionInput = {
  on?: boolean;
  theme?: string;
  brightness?: unknown;
};

export type HueActionPlan = {
  payload: HueActionPayload;
  on: boolean;
  theme?: HueTheme;
  /** Percent 1-100 when a brightness was applied (explicitly or by theme). */
  brightness?: number;
};

/** Validate on/theme/brightness and build the Hue group `action` body. */
export function buildHueActionPlan(input: HueActionInput): HueActionPlan {
  const hasOn = typeof input.on === "boolean";
  const themeRaw = input.theme?.trim().toLowerCase() ?? "";
  const theme = themeRaw ? (themeRaw as HueTheme) : undefined;
  const percent = parseHueBrightnessPercent(input.brightness);

  if (!hasOn && !theme && percent === undefined) {
    throw new Error(
      "Say on/off, a brightness percent (0-100), or a theme: bright, relax, focus, nightlight",
    );
  }
  if (theme && !(theme in HUE_THEMES)) {
    throw new Error("Unknown theme. Use bright, relax, focus, or nightlight.");
  }
  if (percent === 0 && theme) {
    throw new Error("Brightness 0 turns the room off, so it can't be combined with a theme.");
  }
  if (input.on === false && ((percent ?? 0) > 0 || theme)) {
    throw new Error("Can't turn a room off and set a brightness or theme at once.");
  }

  if (percent === 0) {
    return { payload: { on: false }, on: false, brightness: 0 };
  }
  if (theme) {
    const base = HUE_THEMES[theme];
    const payload: HueActionPayload =
      percent === undefined ? { ...base } : { ...base, bri: percentToHueBri(percent) };
    return {
      payload,
      on: true,
      theme,
      brightness: hueBriToPercent(payload.bri ?? base.bri),
    };
  }
  if (percent !== undefined) {
    const bri = percentToHueBri(percent);
    return { payload: { on: true, bri }, on: true, brightness: percent };
  }
  return { payload: { on: Boolean(input.on) }, on: Boolean(input.on) };
}
