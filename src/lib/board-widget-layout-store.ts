import fs from "fs/promises";
import path from "path";
import {
  isSharedBoardPrefsOwner,
  resolveBoardPrefsOwner,
  type BoardPrefsOwner,
} from "./board-prefs-scope";
import {
  defaultBoardWidgetLayout,
  normalizeBoardWidgetLayout,
  type BoardWidgetLayout,
} from "./board-widget-layout";
import { getDataDir } from "./data-dir";

const LAYOUT_FILE = "board-widget-layout.json";
const USERS_DIR = "board-widget-layout.users";

function layoutPathFor(owner: BoardPrefsOwner): string {
  if (isSharedBoardPrefsOwner(owner)) {
    return path.join(getDataDir(), LAYOUT_FILE);
  }
  return path.join(getDataDir(), USERS_DIR, `${owner.slug}.json`);
}

async function readLayoutFile(filePath: string): Promise<BoardWidgetLayout | null> {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return normalizeBoardWidgetLayout(JSON.parse(raw));
  } catch {
    return null;
  }
}

async function writeLayoutFile(
  filePath: string,
  layout: BoardWidgetLayout,
): Promise<BoardWidgetLayout> {
  const normalized = normalizeBoardWidgetLayout(layout);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(normalized, null, 2), "utf-8");
  return normalized;
}

export async function readSharedBoardWidgetLayout(): Promise<BoardWidgetLayout> {
  return (
    (await readLayoutFile(path.join(getDataDir(), LAYOUT_FILE))) ??
    defaultBoardWidgetLayout()
  );
}

export async function readBoardWidgetLayout(
  signedInEmail?: string | null,
): Promise<BoardWidgetLayout> {
  const owner = resolveBoardPrefsOwner(signedInEmail);
  if (isSharedBoardPrefsOwner(owner)) {
    return readSharedBoardWidgetLayout();
  }
  const personalPath = layoutPathFor(owner);
  const existing = await readLayoutFile(personalPath);
  if (existing) return existing;
  const seeded = await readSharedBoardWidgetLayout();
  return writeLayoutFile(personalPath, seeded);
}

export async function writeBoardWidgetLayout(
  layout: BoardWidgetLayout,
  signedInEmail?: string | null,
): Promise<BoardWidgetLayout> {
  const owner = resolveBoardPrefsOwner(signedInEmail);
  return writeLayoutFile(layoutPathFor(owner), layout);
}
