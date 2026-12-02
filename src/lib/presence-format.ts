/** Client-safe presence helpers (no Node fs). */

export const DEFAULT_AWAY_AFTER_MS = 12 * 60 * 1000;

export type PresenceDeviceMapping = {
  personPath: string;
  name: string;
  /** null = not tracked */
  ip: string | null;
};

export type PresencePersonState = {
  personPath: string;
  name: string;
  home: boolean;
  lastSeenAt: string | null;
  method: "wifi";
};

export type PresenceSnapshot = {
  updatedAt: string | null;
  source: string | null;
  people: PresencePersonState[];
  homeCount: number;
  awayCount: number;
  trackedCount: number;
  awayAfterMs: number;
};

export type PresenceReportSighting = {
  /** Prefer IP; personPath used when IP unknown. */
  ip?: string | null;
  personPath?: string | null;
  reachable: boolean;
  at?: string | null;
};

const IPV4 =
  /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;

export function isValidIpv4(value: string): boolean {
  return IPV4.test(value.trim());
}

export function normalizePersonPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let path = raw.trim().replace(/^\/+/, "").replace(/\\/g, "/");
  if (!path) return null;
  if (!path.toLowerCase().endsWith(".md")) path = `${path}.md`;
  if (!path.toLowerCase().startsWith("people/")) {
    path = `people/${path.replace(/^people\//i, "")}`;
  }
  // Reject traversal / odd paths.
  if (path.includes("..") || path.includes("//")) return null;
  const rest = path.slice("people/".length);
  if (!rest || rest.includes("/")) return null;
  return `people/${rest}`;
}

export function normalizeIp(raw: unknown): string | null {
  if (raw == null || raw === "") return null;
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || /^none$/i.test(trimmed)) return null;
  if (!isValidIpv4(trimmed)) return null;
  return trimmed;
}

export function displayNameFromPersonPath(personPath: string, fallback?: string): string {
  if (fallback?.trim()) return fallback.trim();
  return personPath
    .replace(/^people\//i, "")
    .replace(/\.md$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Merge stored IP mappings onto the current wiki people list. */
export function mergePresencePeople(
  wikiPeople: { path: string; name: string }[],
  stored: { personPath: string; ip: string | null }[],
): PresenceDeviceMapping[] {
  const byPath = new Map<string, string | null>();
  for (const row of stored) {
    const path = normalizePersonPath(row.personPath);
    if (!path) continue;
    byPath.set(path.toLowerCase(), normalizeIp(row.ip));
  }

  const out: PresenceDeviceMapping[] = wikiPeople
    .map((p) => {
      const path = normalizePersonPath(p.path);
      if (!path) return null;
      return {
        personPath: path,
        name: p.name.trim() || displayNameFromPersonPath(path),
        ip: byPath.has(path.toLowerCase()) ? byPath.get(path.toLowerCase())! : null,
      };
    })
    .filter((p): p is PresenceDeviceMapping => p != null);

  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export type PresenceDevicesPutResult =
  | { ok: false; error: string; status: 400 }
  | { ok: true; devices: { personPath: string; ip: string | null }[] };

/** Validate Settings PUT body. Rejects duplicate IPs and bad addresses. */
export function normalizePresenceDevicesPut(body: unknown): PresenceDevicesPutResult {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "Expected JSON object with devices[]", status: 400 };
  }
  const devicesRaw = (body as { devices?: unknown }).devices;
  if (!Array.isArray(devicesRaw)) {
    return { ok: false, error: "Expected devices array", status: 400 };
  }

  const devices: { personPath: string; ip: string | null }[] = [];
  const seenPath = new Set<string>();
  const seenIp = new Map<string, string>();

  for (const row of devicesRaw) {
    if (!row || typeof row !== "object") {
      return { ok: false, error: "Each device must be an object", status: 400 };
    }
    const r = row as { personPath?: unknown; ip?: unknown };
    const personPath = normalizePersonPath(r.personPath);
    if (!personPath) {
      return { ok: false, error: "Invalid personPath", status: 400 };
    }
    const key = personPath.toLowerCase();
    if (seenPath.has(key)) {
      return { ok: false, error: `Duplicate personPath: ${personPath}`, status: 400 };
    }
    seenPath.add(key);

    if (r.ip != null && r.ip !== "" && typeof r.ip === "string" && !/^none$/i.test(r.ip.trim())) {
      if (!isValidIpv4(r.ip)) {
        return {
          ok: false,
          error: `Invalid IPv4 for ${personPath}: ${String(r.ip)}`,
          status: 400,
        };
      }
    }
    const ip = normalizeIp(r.ip);
    if (ip) {
      const other = seenIp.get(ip);
      if (other) {
        return {
          ok: false,
          error: `IP ${ip} is already assigned to ${other}`,
          status: 400,
        };
      }
      seenIp.set(ip, personPath);
    }
    devices.push({ personPath, ip });
  }

  return { ok: true, devices };
}

export function emptyPresenceSnapshot(awayAfterMs = DEFAULT_AWAY_AFTER_MS): PresenceSnapshot {
  return {
    updatedAt: null,
    source: null,
    people: [],
    homeCount: 0,
    awayCount: 0,
    trackedCount: 0,
    awayAfterMs,
  };
}

/**
 * Apply a sidecar report onto prior person state.
 * Reachable → home + lastSeenAt; unreachable does not immediately mark away
 * (hysteresis uses awayAfterMs against lastSeenAt).
 */
export function applyPresenceReport(args: {
  devices: PresenceDeviceMapping[];
  priorPeople: PresencePersonState[];
  sightings: PresenceReportSighting[];
  source?: string | null;
  nowMs?: number;
  awayAfterMs?: number;
}): PresenceSnapshot {
  const nowMs = args.nowMs ?? Date.now();
  const awayAfterMs = args.awayAfterMs ?? DEFAULT_AWAY_AFTER_MS;
  const tracked = args.devices.filter((d) => d.ip);

  const priorByPath = new Map(
    args.priorPeople.map((p) => [p.personPath.toLowerCase(), p] as const),
  );

  const byIp = new Map<string, PresenceReportSighting>();
  const byPath = new Map<string, PresenceReportSighting>();
  for (const s of args.sightings) {
    const ip = normalizeIp(s.ip);
    if (ip) byIp.set(ip, s);
    const path = normalizePersonPath(s.personPath ?? null);
    if (path) byPath.set(path.toLowerCase(), s);
  }

  const people: PresencePersonState[] = tracked.map((d) => {
    const prior = priorByPath.get(d.personPath.toLowerCase());
    const sighting = (d.ip && byIp.get(d.ip)) || byPath.get(d.personPath.toLowerCase());
    let lastSeenAt = prior?.lastSeenAt ?? null;

    if (sighting?.reachable) {
      const at = sighting.at && !Number.isNaN(Date.parse(sighting.at))
        ? new Date(sighting.at).toISOString()
        : new Date(nowMs).toISOString();
      lastSeenAt = at;
    }

    const lastMs = lastSeenAt ? Date.parse(lastSeenAt) : NaN;
    const home =
      Number.isFinite(lastMs) && nowMs - lastMs <= awayAfterMs;

    return {
      personPath: d.personPath,
      name: d.name,
      home,
      lastSeenAt,
      method: "wifi" as const,
    };
  });

  people.sort((a, b) => {
    if (a.home !== b.home) return a.home ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  const homeCount = people.filter((p) => p.home).length;
  return {
    updatedAt: new Date(nowMs).toISOString(),
    source: args.source?.trim() || "wifi-ping",
    people,
    homeCount,
    awayCount: people.length - homeCount,
    trackedCount: people.length,
    awayAfterMs,
  };
}

export function formatPresenceSummary(snapshot: PresenceSnapshot): string {
  if (!snapshot.trackedCount) return "No phones mapped yet (Settings → Who’s home).";
  const home = snapshot.people.filter((p) => p.home).map((p) => p.name);
  const away = snapshot.people.filter((p) => !p.home).map((p) => p.name);
  const bits: string[] = [];
  if (home.length) bits.push(`Home: ${home.join(", ")}`);
  if (away.length) bits.push(`Away: ${away.join(", ")}`);
  return bits.join(" · ") || "No one tracked";
}
