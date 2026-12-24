import fs from "fs/promises";
import path from "path";
import {
  isSharedBoardPrefsOwner,
  resolveBoardPrefsOwner,
  type BoardPrefsOwner,
} from "./board-prefs-scope";
import {
  DEFAULT_BOARD_SETTINGS,
  HOUSEHOLD_BOARD_SETTING_KEYS,
  mergeBoardSettings,
  normalizeBoardSettings,
  type BoardSettings,
} from "./board-settings";
import { getDataDir } from "./data-dir";

const HOUSEHOLD_KEY_SET = new Set<string>(HOUSEHOLD_BOARD_SETTING_KEYS);

const SETTINGS_FILE = "board-settings.json";
const USERS_DIR = "board-settings.users";

function settingsPathFor(owner: BoardPrefsOwner): string {
  if (isSharedBoardPrefsOwner(owner)) {
    return path.join(getDataDir(), SETTINGS_FILE);
  }
  return path.join(getDataDir(), USERS_DIR, `${owner.slug}.json`);
}

async function readSettingsFile(filePath: string): Promise<BoardSettings | null> {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return normalizeBoardSettings(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function writeSettingsFile(
  filePath: string,
  settings: BoardSettings,
): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(settings, null, 2), "utf-8");
}

/** Household settings (Gemini model + thinking + wall defaults). Always the shared file. */
export async function readSharedBoardSettings(): Promise<BoardSettings> {
  return (
    (await readSettingsFile(path.join(getDataDir(), SETTINGS_FILE))) ?? {
      ...DEFAULT_BOARD_SETTINGS,
    }
  );
}

/**
 * Effective settings for this viewer: personal theme/night when signed in as a
 * non-wall user; Gemini model and thinking always from the shared household file.
 */
export async function readBoardSettings(
  signedInEmail?: string | null,
): Promise<BoardSettings> {
  const owner = resolveBoardPrefsOwner(signedInEmail);
  const shared = await readSharedBoardSettings();
  if (isSharedBoardPrefsOwner(owner)) return shared;

  const personalPath = settingsPathFor(owner);
  let personal = await readSettingsFile(personalPath);
  if (!personal) {
    // Seed once from household so phones start from the wall look.
    personal = { ...shared };
    await writeSettingsFile(personalPath, personal);
  }
  return {
    ...personal,
    geminiModel: shared.geminiModel,
    geminiThinkingLevel: shared.geminiThinkingLevel,
  };
}

/**
 * Personal viewers may change theme/night (their `*.users/` file only).
 * geminiModel and geminiThinkingLevel always read/write the household
 * `board-settings.json`. Wall / unlocked writes the shared file.
 */
export async function updateBoardSettings(
  patch: unknown,
  signedInEmail?: string | null,
): Promise<BoardSettings> {
  const owner = resolveBoardPrefsOwner(signedInEmail);
  const shared = await readSharedBoardSettings();

  if (isSharedBoardPrefsOwner(owner)) {
    const next = mergeBoardSettings(shared, patch);
    await writeSettingsFile(path.join(getDataDir(), SETTINGS_FILE), next);
    return next;
  }

  const personalPath = settingsPathFor(owner);
  const existing =
    (await readSettingsFile(personalPath)) ?? {
      ...shared,
    };

  // Split the patch: household keys never live only on the personal file.
  const householdPatch =
    patch && typeof patch === "object" && !Array.isArray(patch)
      ? Object.fromEntries(
          Object.entries(patch as Record<string, unknown>).filter(([key]) =>
            HOUSEHOLD_KEY_SET.has(key),
          ),
        )
      : {};

  let nextShared = shared;
  if (Object.keys(householdPatch).length > 0) {
    nextShared = mergeBoardSettings(shared, householdPatch);
    await writeSettingsFile(path.join(getDataDir(), SETTINGS_FILE), nextShared);
  }

  const personalPatch =
    patch && typeof patch === "object" && !Array.isArray(patch)
      ? Object.fromEntries(
          Object.entries(patch as Record<string, unknown>).filter(
            ([key]) => !HOUSEHOLD_KEY_SET.has(key),
          ),
        )
      : {};
  const merged = mergeBoardSettings(
    {
      ...existing,
      geminiModel: nextShared.geminiModel,
      geminiThinkingLevel: nextShared.geminiThinkingLevel,
    },
    personalPatch,
  );

  const personalNext: BoardSettings = {
    ...merged,
    geminiModel: nextShared.geminiModel,
    geminiThinkingLevel: nextShared.geminiThinkingLevel,
  };
  // Persist personal look only; Gemini always comes from the household file.
  await writeSettingsFile(personalPath, {
    nightMode: personalNext.nightMode,
    nightStartRule: personalNext.nightStartRule,
    nightStartTime: personalNext.nightStartTime,
    nightEndRule: personalNext.nightEndRule,
    nightEndTime: personalNext.nightEndTime,
    privacyAwayScreensaver: personalNext.privacyAwayScreensaver,
    theme: personalNext.theme,
    // Mirror shared Gemini so older readers of the personal file stay coherent.
    geminiModel: nextShared.geminiModel,
    geminiThinkingLevel: nextShared.geminiThinkingLevel,
  });
  return personalNext;
}
