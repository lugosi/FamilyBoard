import fs from "fs/promises";
import path from "path";
import { getDataDir } from "./data-dir";
import {
  DEFAULT_AWAY_AFTER_MS,
  emptyPresenceSnapshot,
  normalizeIp,
  normalizePersonPath,
  type PresencePersonState,
  type PresenceSnapshot,
} from "./presence-format";

const DEVICES_FILE = "presence-devices.json";
const STATE_FILE = "presence-state.json";

export type StoredPresenceDevices = {
  devices: { personPath: string; ip: string | null; name: string | null }[];
  awayAfterMs?: number;
};

export async function readStoredPresenceDevices(): Promise<StoredPresenceDevices> {
  try {
    const raw = await fs.readFile(path.join(getDataDir(), DEVICES_FILE), "utf-8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object") return { devices: [] };
    const o = parsed as { devices?: unknown; awayAfterMs?: unknown };
    const devices: { personPath: string; ip: string | null; name: string | null }[] =
      [];
    if (Array.isArray(o.devices)) {
      for (const row of o.devices) {
        if (!row || typeof row !== "object") continue;
        const r = row as { personPath?: unknown; ip?: unknown; name?: unknown };
        const personPath = normalizePersonPath(r.personPath);
        if (!personPath) continue;
        devices.push({
          personPath,
          ip: normalizeIp(r.ip),
          name:
            typeof r.name === "string" && r.name.trim() ? r.name.trim() : null,
        });
      }
    }
    const awayAfterMs =
      typeof o.awayAfterMs === "number" &&
      Number.isFinite(o.awayAfterMs) &&
      o.awayAfterMs >= 60_000
        ? Math.floor(o.awayAfterMs)
        : undefined;
    return { devices, awayAfterMs };
  } catch {
    return { devices: [] };
  }
}

export async function writeStoredPresenceDevices(
  devices: { personPath: string; ip: string | null; name?: string | null }[],
  awayAfterMs?: number,
): Promise<StoredPresenceDevices> {
  const next: StoredPresenceDevices = {
    devices: devices.map((d) => ({
      personPath: d.personPath,
      ip: d.ip,
      name: d.name?.trim() || null,
    })),
  };
  if (awayAfterMs != null) next.awayAfterMs = awayAfterMs;
  else {
    const prev = await readStoredPresenceDevices();
    if (prev.awayAfterMs != null) next.awayAfterMs = prev.awayAfterMs;
  }
  await fs.mkdir(getDataDir(), { recursive: true });
  await fs.writeFile(
    path.join(getDataDir(), DEVICES_FILE),
    JSON.stringify(next, null, 2),
    "utf-8",
  );
  return next;
}

function normalizeStoredSnapshot(raw: unknown): PresenceSnapshot {
  const empty = emptyPresenceSnapshot();
  if (!raw || typeof raw !== "object") return empty;
  const o = raw as Record<string, unknown>;
  const people: PresencePersonState[] = [];
  if (Array.isArray(o.people)) {
    for (const row of o.people) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const personPath = normalizePersonPath(r.personPath);
      if (!personPath) continue;
      const name =
        typeof r.name === "string" && r.name.trim()
          ? r.name.trim()
          : personPath;
      const lastSeenAt =
        typeof r.lastSeenAt === "string" && !Number.isNaN(Date.parse(r.lastSeenAt))
          ? new Date(r.lastSeenAt).toISOString()
          : null;
      people.push({
        personPath,
        name,
        home: Boolean(r.home),
        lastSeenAt,
        method: "wifi",
      });
    }
  }
  const awayAfterMs =
    typeof o.awayAfterMs === "number" && Number.isFinite(o.awayAfterMs)
      ? Math.floor(o.awayAfterMs)
      : DEFAULT_AWAY_AFTER_MS;
  const homeCount = people.filter((p) => p.home).length;
  return {
    updatedAt:
      typeof o.updatedAt === "string" && !Number.isNaN(Date.parse(o.updatedAt))
        ? new Date(o.updatedAt).toISOString()
        : null,
    source: typeof o.source === "string" ? o.source : null,
    people,
    homeCount,
    awayCount: people.length - homeCount,
    trackedCount: people.length,
    awayAfterMs,
  };
}

export async function readPresenceState(): Promise<PresenceSnapshot> {
  try {
    const raw = await fs.readFile(path.join(getDataDir(), STATE_FILE), "utf-8");
    return normalizeStoredSnapshot(JSON.parse(raw));
  } catch {
    return emptyPresenceSnapshot();
  }
}

export async function writePresenceState(
  snapshot: PresenceSnapshot,
): Promise<PresenceSnapshot> {
  await fs.mkdir(getDataDir(), { recursive: true });
  await fs.writeFile(
    path.join(getDataDir(), STATE_FILE),
    JSON.stringify(snapshot, null, 2),
    "utf-8",
  );
  return snapshot;
}
