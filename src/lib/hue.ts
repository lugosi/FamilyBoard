import fs from "fs/promises";
import path from "path";
import { getDataDir } from "./data-dir";
import { buildHueActionPlan, hueBriToPercent, type HueTheme } from "./hue-action";
import {
  HueError,
  isHueNetworkFailure,
  resolveHueBridgeIpWith,
  type HueBridgeRecord,
} from "./hue-discover";
import { squashHueAreaName } from "./hue-name";

export { HUE_THEMES, type HueTheme } from "./hue-action";
export { squashHueAreaName } from "./hue-name";
export {
  discoverHueBridgeIps,
  formatHueError,
  HueError,
  isHueNetworkFailure,
  pickHueBridgeCandidates,
  type HueErrorCode,
  type HueBridgeRecord as HueFile,
} from "./hue-discover";

const HUE_FILE = "hue.json";
const BRIDGE_REQUEST_MS = 8000;

export type HueArea = {
  id: string;
  name: string;
  type: "room" | "zone";
  on: boolean;
  /** Last brightness set on the group, 1-100 percent (from the bridge's group action). */
  brightness?: number;
};

type HueFetch = typeof fetch;

function hueFetch(): HueFetch {
  return globalThis.fetch.bind(globalThis);
}

async function readHueFile(): Promise<HueBridgeRecord> {
  try {
    const raw = await fs.readFile(path.join(getDataDir(), HUE_FILE), "utf-8");
    const parsed = JSON.parse(raw) as HueBridgeRecord;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

async function writeHueFile(next: HueBridgeRecord): Promise<void> {
  await fs.writeFile(
    path.join(getDataDir(), HUE_FILE),
    JSON.stringify(next, null, 2),
    "utf-8",
  );
}

async function updateHueFile(patch: Partial<HueBridgeRecord>): Promise<HueBridgeRecord> {
  const current = await readHueFile();
  const next: HueBridgeRecord = { ...current };
  for (const [key, value] of Object.entries(patch) as Array<
    [keyof HueBridgeRecord, string | undefined]
  >) {
    if (value === undefined) delete next[key];
    else next[key] = value;
  }
  await writeHueFile(next);
  return next;
}

function hueStore(fetchImpl?: HueFetch) {
  return {
    read: readHueFile,
    write: writeHueFile,
    envIp: getHueBridgeIpEnv,
    fetchImpl,
  };
}

/** Env hint only — may be stale after a DHCP change / blackout. */
export function getHueBridgeIpEnv(): string | null {
  const ip = process.env.HUE_BRIDGE_IP?.trim();
  return ip || null;
}

/** @deprecated Prefer getHueBridgeIpEnv / resolveHueBridgeIp. Kept for older call sites. */
export function getHueBridgeIp(): string | null {
  return getHueBridgeIpEnv();
}

export async function readHueUsername(): Promise<string | null> {
  const envUser = process.env.HUE_USERNAME?.trim();
  if (envUser) return envUser;
  const file = await readHueFile();
  return file.username?.trim() || null;
}

export async function writeHueUsername(username: string): Promise<void> {
  await updateHueFile({ username });
}

export async function readCachedHueBridgeIp(): Promise<string | null> {
  const file = await readHueFile();
  return file.bridgeIp?.trim() || null;
}

export async function getKnownHueBridgeIp(): Promise<string | null> {
  return (await readCachedHueBridgeIp()) || getHueBridgeIpEnv();
}

/** Paired username is enough — bridge IP can be rediscovered after DHCP changes. */
export async function isHueConfigured(): Promise<boolean> {
  return Boolean(await readHueUsername());
}

export async function clearCachedHueBridgeIp(): Promise<void> {
  await updateHueFile({ bridgeIp: undefined });
}

export async function resolveHueBridgeIp(options?: {
  forceRediscover?: boolean;
  fetchImpl?: HueFetch;
}): Promise<string> {
  return resolveHueBridgeIpWith(hueStore(options?.fetchImpl), {
    forceRediscover: options?.forceRediscover,
  });
}

export async function rediscoverHueBridge(options?: {
  fetchImpl?: HueFetch;
}): Promise<{ bridgeIp: string; bridgeId?: string }> {
  const bridgeIp = await resolveHueBridgeIp({
    forceRediscover: true,
    fetchImpl: options?.fetchImpl,
  });
  const file = await readHueFile();
  return { bridgeIp, bridgeId: file.bridgeId };
}

export async function hueBridgeFetch(
  bridgeIp: string,
  username: string,
  resourcePath: string,
  init?: RequestInit,
): Promise<Response> {
  const url = `http://${bridgeIp}/api/${username}${resourcePath}`;
  try {
    return await fetch(url, {
      ...init,
      headers: {
        Accept: "application/json",
        ...(init?.headers as Record<string, string>),
      },
      cache: "no-store",
      signal: init?.signal ?? AbortSignal.timeout(BRIDGE_REQUEST_MS),
    });
  } catch (e) {
    if (isHueNetworkFailure(e)) {
      throw new HueError(
        "unreachable",
        `Hue bridge at ${bridgeIp} did not respond.`,
        "The bridge IP may have changed after a power outage. Tap Find bridge on the Hue widget.",
      );
    }
    throw e;
  }
}

function throwIfHueApiErrors(payload: unknown, bridgeIp: string): void {
  if (!Array.isArray(payload)) return;
  const failed = payload.find(
    (r): r is { error: { type?: number; description?: string } } =>
      Boolean(r) && typeof r === "object" && "error" in r,
  );
  if (!failed) return;
  const type = failed.error.type;
  const description = failed.error.description ?? "unknown error";
  if (type === 1) {
    throw new HueError(
      "unauthorized",
      "Hue bridge rejected the username (unauthorized).",
      "Press the link button on the Hue bridge, then tap Pair bridge on the board within about 30 seconds.",
    );
  }
  throw new HueError(
    "bridge_error",
    `Hue bridge at ${bridgeIp} rejected the request: ${description}`,
  );
}

async function requireHue(): Promise<{ bridgeIp: string; username: string }> {
  const username = await readHueUsername();
  if (!username) {
    throw new HueError(
      "not_configured",
      "Hue is not paired yet.",
      "Press the link button on the Hue bridge, then tap Pair bridge on the board (Find bridge first if the IP is unknown).",
    );
  }
  const bridgeIp = await resolveHueBridgeIp();
  return { bridgeIp, username };
}

async function withHueBridgeRetry<T>(
  run: (bridgeIp: string, username: string) => Promise<T>,
): Promise<T> {
  const { bridgeIp, username } = await requireHue();
  try {
    return await run(bridgeIp, username);
  } catch (e) {
    if (!isHueNetworkFailure(e)) throw e;
    const cached = await readCachedHueBridgeIp();
    if (cached === bridgeIp) await clearCachedHueBridgeIp();
    const nextIp = await resolveHueBridgeIp({ forceRediscover: true });
    return await run(nextIp, username);
  }
}

export async function listHueAreas(): Promise<HueArea[]> {
  return withHueBridgeRetry(async (bridgeIp, username) => {
    const res = await hueBridgeFetch(bridgeIp, username, "/groups");
    if (!res.ok) {
      throw new HueError(
        "bridge_error",
        `Hue bridge at ${bridgeIp} returned ${res.status}`,
      );
    }
    const raw = (await res.json()) as unknown;
    throwIfHueApiErrors(raw, bridgeIp);
    const groups = raw as Record<
      string,
      {
        name?: string;
        type?: string;
        state?: { any_on?: boolean };
        action?: { on?: boolean; bri?: number };
      }
    >;
    return Object.entries(groups)
      .map(([id, g]) => {
        const t = (g.type ?? "").toLowerCase();
        if (t !== "room" && t !== "zone") return null;
        return {
          id,
          name: g.name ?? `Area ${id}`,
          type: t as "room" | "zone",
          on: Boolean(g.state?.any_on ?? g.action?.on),
          ...(typeof g.action?.bri === "number"
            ? { brightness: hueBriToPercent(g.action.bri) }
            : {}),
        };
      })
      .filter((v): v is HueArea => Boolean(v))
      .sort((a, b) => a.name.localeCompare(b.name));
  });
}

/** Resolve a spoken room name like "living room" to a Hue room/zone. */
export async function findHueArea(query: string): Promise<HueArea> {
  const areas = await listHueAreas();
  const q = squashHueAreaName(query);
  if (!q) throw new HueError("bridge_error", "Which room? e.g. Living room");
  const exact = areas.find((a) => squashHueAreaName(a.name) === q);
  if (exact) return exact;
  const partial = areas.filter((a) => {
    const n = squashHueAreaName(a.name);
    return n.includes(q) || q.includes(n);
  });
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    throw new HueError(
      "bridge_error",
      `Several rooms match “${query}”: ${partial.map((a) => a.name).join(", ")}. Which one?`,
    );
  }
  throw new HueError(
    "bridge_error",
    `No Hue room named “${query}”. Rooms: ${areas.map((a) => a.name).join(", ") || "(none)"}`,
  );
}

export async function controlHueArea(input: {
  area: string;
  on?: boolean;
  theme?: string;
  /** Percent 0-100 (also "40%"); 0 turns the room off. */
  brightness?: unknown;
}): Promise<{ area: HueArea; on: boolean; theme?: HueTheme; brightness?: number }> {
  const plan = buildHueActionPlan(input);
  const area = await findHueArea(input.area);
  return withHueBridgeRetry(async (bridgeIp, username) => {
    const res = await hueBridgeFetch(bridgeIp, username, `/groups/${area.id}/action`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(plan.payload),
    });
    if (!res.ok) {
      throw new HueError(
        "bridge_error",
        `Hue bridge at ${bridgeIp} returned ${res.status}`,
      );
    }
    const errors = await res.json().catch(() => []);
    throwIfHueApiErrors(errors, bridgeIp);
    return {
      area: {
        ...area,
        on: plan.on,
        ...(plan.brightness !== undefined && plan.brightness > 0
          ? { brightness: plan.brightness }
          : {}),
      },
      on: plan.on,
      ...(plan.theme ? { theme: plan.theme } : {}),
      ...(plan.brightness !== undefined ? { brightness: plan.brightness } : {}),
    };
  });
}

export async function pairHueBridge(options?: {
  fetchImpl?: HueFetch;
}): Promise<{ username: string; bridgeIp: string }> {
  const fetchImpl = options?.fetchImpl ?? hueFetch();
  const bridgeIp = await resolveHueBridgeIp({ fetchImpl });
  let res: Response;
  try {
    res = await fetchImpl(`http://${bridgeIp}/api`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ devicetype: "family-board#truenas" }),
      signal: AbortSignal.timeout(BRIDGE_REQUEST_MS),
    });
  } catch (e) {
    if (isHueNetworkFailure(e)) {
      throw new HueError(
        "unreachable",
        `Hue bridge at ${bridgeIp} did not respond while pairing.`,
        "Tap Find bridge, then press the link button and try Pair again.",
      );
    }
    throw e;
  }

  const data = (await res.json()) as unknown;
  if (!Array.isArray(data) || data.length === 0) {
    throw new HueError("bridge_error", "Unexpected bridge response while pairing.");
  }

  const first = data[0] as Record<string, unknown>;
  if ("error" in first) {
    const err = first.error as { type?: number; description?: string };
    if (err.type === 101) {
      throw new HueError(
        "unauthorized",
        err.description ?? "link button not pressed",
        "Press the link button on the Hue bridge, then try Pair again within about 30 seconds.",
      );
    }
    throw new HueError("bridge_error", err.description ?? "pair_failed");
  }

  const success = first.success as { username?: string } | undefined;
  const username = success?.username;
  if (!username) {
    throw new HueError("bridge_error", "No username returned from the Hue bridge.");
  }

  let bridgeId: string | undefined;
  try {
    const cfgRes = await fetchImpl(`http://${bridgeIp}/api/config`, {
      cache: "no-store",
      signal: AbortSignal.timeout(BRIDGE_REQUEST_MS),
    });
    if (cfgRes.ok) {
      const cfg = (await cfgRes.json()) as { bridgeid?: string };
      if (cfg.bridgeid) bridgeId = String(cfg.bridgeid).toLowerCase();
    }
  } catch {
    // optional
  }

  await updateHueFile({
    username,
    bridgeIp,
    ...(bridgeId ? { bridgeId } : {}),
  });
  return { username, bridgeIp };
}
