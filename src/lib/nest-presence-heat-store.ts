import fs from "fs/promises";
import path from "path";
import { getDataDir } from "./data-dir";
import {
  defaultPresenceHeatConfig,
  emptyPresenceHeatRuntime,
  normalizeStoredPresenceHeat,
  type StoredPresenceHeat,
} from "./nest-presence-heat-format";

const FILE = "nest-presence-heat.json";

export type { StoredPresenceHeat };
export { normalizeStoredPresenceHeat };

export async function readPresenceHeatStore(): Promise<StoredPresenceHeat> {
  try {
    const raw = await fs.readFile(path.join(getDataDir(), FILE), "utf-8");
    return normalizeStoredPresenceHeat(JSON.parse(raw));
  } catch {
    return {
      config: defaultPresenceHeatConfig(),
      runtime: emptyPresenceHeatRuntime(),
    };
  }
}

export async function writePresenceHeatStore(
  stored: StoredPresenceHeat,
): Promise<StoredPresenceHeat> {
  await fs.mkdir(getDataDir(), { recursive: true });
  const payload = {
    ...stored.config,
    runtime: stored.runtime,
  };
  await fs.writeFile(
    path.join(getDataDir(), FILE),
    JSON.stringify(payload, null, 2),
    "utf-8",
  );
  return stored;
}

export async function updatePresenceHeatStore(
  patch: (prev: StoredPresenceHeat) => StoredPresenceHeat,
): Promise<StoredPresenceHeat> {
  const prev = await readPresenceHeatStore();
  const next = patch(prev);
  return writePresenceHeatStore(next);
}
