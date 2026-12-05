import fs from "fs/promises";
import path from "path";
import {
  isSharedBoardPrefsOwner,
  resolveBoardPrefsOwner,
  type BoardPrefsOwner,
} from "./board-prefs-scope";
import {
  DEFAULT_BOARD_SETTINGS,
  mergeBoardSettings,
  normalizeBoardSettings,
  type BoardSettings,
} from "./board-settings";
import { getDataDir } from "./data-dir";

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

/** Household settings (Gemini model + wall defaults). Always the shared file. */
export async function readSharedBoardSettings(): Promise<BoardSettings> {
  return (
    (await readSettingsFile(path.join(getDataDir(), SETTINGS_FILE))) ?? {
      ...DEFAULT_BOARD_SETTINGS,
    }
  );
}

/**
 * Effective settings for this viewer: personal theme/night when signed in as a
 * non-wall user; Gemini model always from the shared household file.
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
  };
}

/**
 * Personal viewers may change theme/night; geminiModel always writes shared.
 * Wall / unlocked writes the whole household file.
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
    (await readSettingsFile(personalPath)) ?? { ...shared };
  const merged = mergeBoardSettings(existing, patch);

  // Gemini model is household-wide — never store a personal override.
  const geminiPatch =
    patch &&
    typeof patch === "object" &&
    !Array.isArray(patch) &&
    "geminiModel" in (patch as object)
      ? { geminiModel: (patch as { geminiModel: unknown }).geminiModel }
      : null;

  let nextShared = shared;
  if (geminiPatch) {
    nextShared = mergeBoardSettings(shared, geminiPatch);
    await writeSettingsFile(path.join(getDataDir(), SETTINGS_FILE), nextShared);
  }

  const personalNext: BoardSettings = {
    ...merged,
    geminiModel: nextShared.geminiModel,
  };
  await writeSettingsFile(personalPath, {
    ...personalNext,
    // Keep file free of a misleading personal gemini pin; always mirror shared.
    geminiModel: nextShared.geminiModel,
  });
  return personalNext;
}
