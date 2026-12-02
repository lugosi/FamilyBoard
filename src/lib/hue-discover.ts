/** Pure + injectable Hue bridge discovery (no DATA_DIR coupling). */

export type HueBridgeRecord = {
  username?: string;
  bridgeIp?: string;
  bridgeId?: string;
};

export type HueErrorCode =
  | "not_configured"
  | "unreachable"
  | "unauthorized"
  | "bridge_error";

export class HueError extends Error {
  readonly code: HueErrorCode;
  readonly hint?: string;

  constructor(code: HueErrorCode, message: string, hint?: string) {
    super(message);
    this.name = "HueError";
    this.code = code;
    this.hint = hint;
  }
}

export function formatHueError(err: unknown): string {
  if (err instanceof HueError) {
    return err.hint ? `${err.message} ${err.hint}` : err.message;
  }
  if (err instanceof Error) return err.message;
  return String(err);
}

export function pickHueBridgeCandidates(input: {
  cachedIp?: string | null;
  envIp?: string | null;
  discoveredIps?: string[];
}): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  const push = (raw: string | null | undefined) => {
    const ip = raw?.trim();
    if (!ip || seen.has(ip)) return;
    seen.add(ip);
    out.push(ip);
  };
  // Prefer the last-known working address over a possibly stale env override.
  push(input.cachedIp);
  push(input.envIp);
  for (const ip of input.discoveredIps ?? []) push(ip);
  return out;
}

export function isHueNetworkFailure(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  if (err instanceof HueError) return err.code === "unreachable";
  const name = "name" in err ? String((err as { name?: string }).name) : "";
  if (name === "AbortError" || name === "TimeoutError") return true;
  const message = "message" in err ? String((err as { message?: string }).message) : "";
  return /fetch failed|ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|network|socket/i.test(
    message,
  );
}

export const HUE_DISCOVERY_URL = "https://discovery.meethue.com/";
export const HUE_BRIDGE_PROBE_MS = 2500;

type HueFetch = typeof fetch;

export type HueDiscoverDeps = {
  read: () => Promise<HueBridgeRecord>;
  write: (next: HueBridgeRecord) => Promise<void>;
  envIp: () => string | null;
  fetchImpl?: HueFetch;
  probeMs?: number;
};

type BridgeProbe = { ip: string; bridgeId?: string };

async function probeHueBridge(
  ip: string,
  fetchImpl: HueFetch,
  probeMs: number,
): Promise<BridgeProbe | null> {
  try {
    const res = await fetchImpl(`http://${ip}/api/config`, {
      cache: "no-store",
      signal: AbortSignal.timeout(probeMs),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { bridgeid?: string; name?: string };
    if (!data || typeof data !== "object" || !data.bridgeid) return null;
    return { ip, bridgeId: String(data.bridgeid).toLowerCase() };
  } catch {
    return null;
  }
}

export async function discoverHueBridgeIps(
  fetchImpl: HueFetch,
  probeMs: number = HUE_BRIDGE_PROBE_MS,
): Promise<Array<{ id?: string; ip: string }>> {
  try {
    const res = await fetchImpl(HUE_DISCOVERY_URL, {
      cache: "no-store",
      signal: AbortSignal.timeout(probeMs),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return [];
    const data = (await res.json()) as unknown;
    if (!Array.isArray(data)) return [];
    const out: Array<{ id?: string; ip: string }> = [];
    for (const row of data) {
      if (!row || typeof row !== "object") continue;
      const rec = row as { id?: string; internalipaddress?: string };
      const ip = rec.internalipaddress?.trim();
      if (!ip) continue;
      out.push({ id: rec.id?.toLowerCase(), ip });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * Resolve a reachable Hue bridge IP.
 * Prefers the cached working address, then env hint, then discovery.meethue.com.
 * On success, replaces any stale cached IP with the working one.
 */
export async function resolveHueBridgeIpWith(
  deps: HueDiscoverDeps,
  options?: { forceRediscover?: boolean },
): Promise<string> {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch.bind(globalThis);
  const probeMs = deps.probeMs ?? HUE_BRIDGE_PROBE_MS;
  const file = await deps.read();
  const envIp = deps.envIp();
  const cachedIp = options?.forceRediscover ? null : file.bridgeIp?.trim() || null;
  const preferredId = file.bridgeId?.toLowerCase();

  const remember = async (probe: BridgeProbe) => {
    if (file.bridgeIp === probe.ip && (!probe.bridgeId || file.bridgeId === probe.bridgeId)) {
      return;
    }
    const next: HueBridgeRecord = { ...file, bridgeIp: probe.ip };
    if (probe.bridgeId) next.bridgeId = probe.bridgeId;
    await deps.write(next);
    file.bridgeIp = next.bridgeIp;
    file.bridgeId = next.bridgeId;
  };

  const tryList = async (ips: string[]): Promise<string | null> => {
    for (const ip of ips) {
      const probe = await probeHueBridge(ip, fetchImpl, probeMs);
      if (!probe) continue;
      if (preferredId && probe.bridgeId && probe.bridgeId !== preferredId) continue;
      await remember(probe);
      return probe.ip;
    }
    return null;
  };

  const localHit = await tryList(
    pickHueBridgeCandidates({
      cachedIp,
      envIp,
    }),
  );
  if (localHit) return localHit;

  const discovered = await discoverHueBridgeIps(fetchImpl, probeMs);
  const ordered = preferredId
    ? [
        ...discovered.filter((d) => d.id && d.id === preferredId),
        ...discovered.filter((d) => !d.id || d.id !== preferredId),
      ]
    : discovered;
  const discoveredHit = await tryList(
    pickHueBridgeCandidates({
      discoveredIps: ordered.map((d) => d.ip),
    }),
  );
  if (discoveredHit) return discoveredHit;

  if (preferredId) {
    for (const entry of discovered) {
      const probe = await probeHueBridge(entry.ip, fetchImpl, probeMs);
      if (!probe) continue;
      await remember(probe);
      return probe.ip;
    }
  }

  if (file.bridgeIp) {
    const next = { ...file };
    delete next.bridgeIp;
    await deps.write(next);
  }

  throw new HueError(
    "unreachable",
    "Could not reach the Hue bridge.",
    "After a power outage the bridge often gets a new IP — tap Find bridge on the Hue widget, or set HUE_BRIDGE_IP to the current address. Pairing is only needed again if the username was cleared.",
  );
}
