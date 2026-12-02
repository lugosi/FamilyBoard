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

/** Freeform / members.md rows live under `local/<slug>` or `members/<slug>`. */
export function localPersonPathFromName(name: string): string | null {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  if (!slug) return null;
  return `local/${slug}`;
}

function normalizeSlugPath(prefix: "local" | "members", path: string): string | null {
  const rest = path
    .slice(prefix.length + 1)
    .replace(/\.md$/i, "")
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!rest || rest.includes("/")) return null;
  return `${prefix}/${rest}`;
}

export function normalizePersonPath(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  let path = raw.trim().replace(/^\/+/, "").replace(/\\/g, "/");
  if (!path) return null;
  if (path.includes("..") || path.includes("//")) return null;

  const lower = path.toLowerCase();
  if (lower.startsWith("local/")) return normalizeSlugPath("local", path);
  if (lower.startsWith("members/")) return normalizeSlugPath("members", path);

  if (!path.toLowerCase().endsWith(".md")) path = `${path}.md`;
  if (!path.toLowerCase().startsWith("people/")) {
    path = `people/${path.replace(/^people\//i, "")}`;
  }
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
    .replace(/^local\//i, "")
    .replace(/^members\//i, "")
    .replace(/\.md$/i, "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

/** Merge eligible wiki people with stored mappings (keeps freeform / stored-only rows). */
export function mergePresencePeople(
  wikiPeople: { path: string; name: string }[],
  stored: { personPath: string; ip: string | null; name?: string | null }[],
): PresenceDeviceMapping[] {
  const storedByPath = new Map<
    string,
    { ip: string | null; name: string | null }
  >();
  for (const row of stored) {
    const path = normalizePersonPath(row.personPath);
    if (!path) continue;
    storedByPath.set(path.toLowerCase(), {
      ip: normalizeIp(row.ip),
      name: typeof row.name === "string" && row.name.trim() ? row.name.trim() : null,
    });
  }

  const out: PresenceDeviceMapping[] = [];
  const seen = new Set<string>();

  for (const p of wikiPeople) {
    const path = normalizePersonPath(p.path);
    if (!path) continue;
    const key = path.toLowerCase();
    seen.add(key);
    const slug = path.includes("/") ? path.slice(path.indexOf("/") + 1) : path;
    const storedRow =
      storedByPath.get(key) ||
      storedByPath.get(`local/${slug}`) ||
      storedByPath.get(`members/${slug}`);
    if (storedRow) {
      seen.add(`local/${slug}`);
      seen.add(`members/${slug}`);
    }
    out.push({
      personPath: path,
      name: p.name.trim() || storedRow?.name || displayNameFromPersonPath(path),
      ip: storedRow ? storedRow.ip : null,
    });
  }

  // Do not keep orphan freeform rows once members.md is the source of truth.
  // (IPs for current members are remapped above via local/members slug alias.)


  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

export type PresenceDevicesPutResult =
  | { ok: false; error: string; status: 400 }
  | { ok: true; devices: { personPath: string; ip: string | null; name: string | null }[] };

/** Validate Settings PUT body. Rejects duplicate IPs and bad addresses. */
export function normalizePresenceDevicesPut(body: unknown): PresenceDevicesPutResult {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "Expected JSON object with devices[]", status: 400 };
  }
  const devicesRaw = (body as { devices?: unknown }).devices;
  if (!Array.isArray(devicesRaw)) {
    return { ok: false, error: "Expected devices array", status: 400 };
  }

  const devices: { personPath: string; ip: string | null; name: string | null }[] =
    [];
  const seenPath = new Set<string>();
  const seenIp = new Map<string, string>();

  for (const row of devicesRaw) {
    if (!row || typeof row !== "object") {
      return { ok: false, error: "Each device must be an object", status: 400 };
    }
    const r = row as { personPath?: unknown; ip?: unknown; name?: unknown };
    let personPath = normalizePersonPath(r.personPath);
    const name =
      typeof r.name === "string" && r.name.trim() ? r.name.trim() : null;
    if (!personPath && name) {
      personPath = localPersonPathFromName(name);
    }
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
    devices.push({
      personPath,
      ip,
      name: name || displayNameFromPersonPath(personPath),
    });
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
  const priorBySlug = new Map(
    args.priorPeople.map((p) => {
      const path = p.personPath.toLowerCase();
      const slash = path.lastIndexOf("/");
      const slug = slash >= 0 ? path.slice(slash + 1).replace(/\.md$/, "") : path;
      return [slug, p] as const;
    }),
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
    const slash = d.personPath.lastIndexOf("/");
    const slug =
      slash >= 0
        ? d.personPath.slice(slash + 1).replace(/\.md$/i, "").toLowerCase()
        : d.personPath.toLowerCase();
    const prior =
      priorByPath.get(d.personPath.toLowerCase()) || priorBySlug.get(slug);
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
