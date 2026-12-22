/** Client-safe board settings (no fs). Persistence lives in board-settings-store.ts. */

export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";

export const GEMINI_MODEL_OPTIONS = [
  {
    id: "gemini-3.5-flash-lite",
    label: "Gemini 3.5 Flash-Lite",
    note: "Default — cheapest",
  },
  { id: "gemini-3.6-flash", label: "Gemini 3.6 Flash", note: "Balanced" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", note: "Faster, smarter" },
  {
    id: "gemini-helium",
    label: "Gemini Helium",
    note: "Most capable — expensive",
  },
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", note: "Legacy" },
] as const;

export type GeminiModelId = (typeof GEMINI_MODEL_OPTIONS)[number]["id"];

/** Older Settings / env ids that should resolve to a current option. */
const LEGACY_GEMINI_MODEL_ALIASES: Record<string, GeminiModelId> = {
  "gemini-4-hydrogen": "gemini-helium",
};

export function canonicalizeGeminiModelId(v: string): string {
  const id = v.trim();
  return LEGACY_GEMINI_MODEL_ALIASES[id] ?? id;
}

export const BOARD_THEMES = [
  {
    id: "slate",
    label: "Slate",
    swatch: { surface: "#0f172a", accent: "#0ea5e9" },
  },
  {
    id: "midnight",
    label: "Midnight",
    swatch: { surface: "#14122e", accent: "#8b7cf6" },
  },
  {
    id: "forest",
    label: "Forest",
    swatch: { surface: "#0b1f17", accent: "#34c98a" },
  },
  {
    id: "ember",
    label: "Ember",
    swatch: { surface: "#1f150d", accent: "#f0922b" },
  },
  {
    id: "github",
    label: "GitHub Dark",
    swatch: { surface: "#0d1117", accent: "#1f6feb" },
  },
  {
    id: "plum",
    label: "Plum",
    swatch: { surface: "#1f1024", accent: "#e164b4" },
  },
] as const;

export type BoardThemeId = (typeof BOARD_THEMES)[number]["id"];

export const DEFAULT_BOARD_THEME: BoardThemeId = "slate";

export type NightStartRule = "clock" | "sun" | "later";
export type NightEndRule = "clock" | "sun" | "earlier";

const NIGHT_TIME = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function parseNightTime(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback;
  const match = NIGHT_TIME.exec(value.trim());
  return match ? `${match[1]}:${match[2]}` : fallback;
}

export type BoardSettings = {
  /**
   * Household-shared (always `board-settings.json`).
   * null = use GEMINI_MODEL from the environment, else the built-in default.
   */
  geminiModel: GeminiModelId | null;
  /** Personal (or wall defaults): greyscale the board on the night schedule. */
  nightMode: boolean;
  /** Personal (or wall defaults): clock = the time, sun = sunset, later = whichever is later. */
  nightStartRule: NightStartRule;
  /** Personal (or wall defaults): local HH:mm. Used by clock and later. */
  nightStartTime: string;
  /** Personal (or wall defaults): clock = the time, sun = sunrise, earlier = whichever is earlier. */
  nightEndRule: NightEndRule;
  /** Personal (or wall defaults): local HH:mm. Used by clock and earlier. */
  nightEndTime: string;
  /**
   * Personal (or wall defaults): when Who’s home reports nobody present, cover
   * the desktop / wall board with a multi-cat screensaver. Phone viewports
   * never show it. Type 0000 to unlock if detection is wrong.
   */
  privacyAwayScreensaver: boolean;
  /** Personal (or wall defaults): colour theme. */
  theme: BoardThemeId;
};

/** Fields that stay household-shared even for personal Sign-In viewers. */
export const HOUSEHOLD_BOARD_SETTING_KEYS = ["geminiModel"] as const;

/** Fields that follow the signed-in personal account (wall uses the shared file). */
export const PERSONAL_BOARD_SETTING_KEYS = [
  "nightMode",
  "nightStartRule",
  "nightStartTime",
  "nightEndRule",
  "nightEndTime",
  "privacyAwayScreensaver",
  "theme",
] as const;

export const DEFAULT_BOARD_SETTINGS: BoardSettings = {
  geminiModel: null,
  nightMode: true,
  nightStartRule: "later",
  nightStartTime: "22:00",
  nightEndRule: "earlier",
  nightEndTime: "07:00",
  privacyAwayScreensaver: false,
  theme: DEFAULT_BOARD_THEME,
};

function clockToMinutes(hhmm: string): number {
  const match = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!match) return 22 * 60;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  if (!Number.isFinite(minutes)) return 22 * 60;
  return Math.min(24 * 60 - 1, Math.max(0, minutes));
}

export function nightWindowFromSettings(
  settings: Pick<
    BoardSettings,
    "nightStartRule" | "nightStartTime" | "nightEndRule" | "nightEndTime"
  >,
) {
  return {
    startRule: settings.nightStartRule,
    startMinutes: clockToMinutes(settings.nightStartTime),
    endRule: settings.nightEndRule,
    endMinutes: clockToMinutes(settings.nightEndTime),
  };
}

export function isGeminiModelId(v: unknown): v is GeminiModelId {
  return (
    typeof v === "string" && GEMINI_MODEL_OPTIONS.some((m) => m.id === v)
  );
}

export function isBoardThemeId(v: unknown): v is BoardThemeId {
  return typeof v === "string" && BOARD_THEMES.some((t) => t.id === v);
}

/** Apply a partial patch on top of `current`; invalid fields keep the current value. */
export function mergeBoardSettings(
  current: BoardSettings,
  patch: unknown,
): BoardSettings {
  const next: BoardSettings = { ...DEFAULT_BOARD_SETTINGS, ...current };
  if (!patch || typeof patch !== "object") return next;
  const p = patch as Record<string, unknown>;
  if ("geminiModel" in p) {
    if (p.geminiModel === null || p.geminiModel === "") next.geminiModel = null;
    else if (typeof p.geminiModel === "string") {
      const id = canonicalizeGeminiModelId(p.geminiModel);
      if (isGeminiModelId(id)) next.geminiModel = id;
    }
  }
  if (typeof p.nightMode === "boolean") next.nightMode = p.nightMode;
  if (p.nightStartRule === "clock" || p.nightStartRule === "sun" || p.nightStartRule === "later") {
    next.nightStartRule = p.nightStartRule;
  }
  if ("nightStartTime" in p) next.nightStartTime = parseNightTime(p.nightStartTime, next.nightStartTime);
  if (p.nightEndRule === "clock" || p.nightEndRule === "sun" || p.nightEndRule === "earlier") {
    next.nightEndRule = p.nightEndRule;
  }
  if ("nightEndTime" in p) next.nightEndTime = parseNightTime(p.nightEndTime, next.nightEndTime);
  if (typeof p.privacyAwayScreensaver === "boolean") {
    next.privacyAwayScreensaver = p.privacyAwayScreensaver;
  }
  if (isBoardThemeId(p.theme)) next.theme = p.theme;
  return next;
}

export function normalizeBoardSettings(raw: unknown): BoardSettings {
  return mergeBoardSettings(DEFAULT_BOARD_SETTINGS, raw);
}

/** Selected model (UI/file) → GEMINI_MODEL env → built-in default. */
export function resolveGeminiModelId(
  settings: Pick<BoardSettings, "geminiModel">,
  envModel?: string | null,
): string {
  if (settings.geminiModel) return settings.geminiModel;
  const env = envModel?.trim();
  return env ? canonicalizeGeminiModelId(env) : DEFAULT_GEMINI_MODEL;
}
