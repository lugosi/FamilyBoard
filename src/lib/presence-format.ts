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

/** Final path segment without `.md` (people/hugo.md → hugo; members/hugo → hugo). */
export function presencePersonSlug(personPath: string): string {
  const lower = personPath.trim().toLowerCase().replace(/\\/g, "/");
  const slash = lower.lastIndexOf("/");
  const rest = slash >= 0 ? lower.slice(slash + 1) : lower;
  return rest.replace(/\.md$/i, "");
}

type StoredPresenceRow = {
  ip: string | null;
  name: string | null;
  personPath: string;
};

function presenceSlugFromLabel(label: string): string {
  return label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Find a stored IP row for a members.md (or other) path.
 * Aliases legacy keys: exact path, local/<slug>, members/<slug>, people/<slug>.md,
 * plus a case-insensitive name match when the stored row has a name, and optional
 * nicknames (e.g. wiki "Caroline" with alias "Caro" → stored members/caro).
 */
export function lookupStoredPresenceRow(
  personPath: string,
  displayName: string | null | undefined,
  storedByPath: Map<string, StoredPresenceRow>,
  storedByName: Map<string, StoredPresenceRow>,
  aliases: string[] = [],
): StoredPresenceRow | null {
  const path = normalizePersonPath(personPath);
  if (!path) return null;
  const key = path.toLowerCase();
  const slug = presencePersonSlug(path);
  const hit =
    storedByPath.get(key) ||
    storedByPath.get(`local/${slug}`) ||
    storedByPath.get(`members/${slug}`) ||
    storedByPath.get(`people/${slug}.md`) ||
    (displayName?.trim()
      ? storedByName.get(displayName.trim().toLowerCase())
      : undefined) ||
    storedByName.get(slug.replace(/-/g, " "));
  if (hit) return hit;

  for (const rawAlias of aliases) {
    const alias = rawAlias.trim();
    if (!alias) continue;
    const aliasSlug = presenceSlugFromLabel(alias);
    const aliasHit =
      storedByName.get(alias.toLowerCase()) ||
      (aliasSlug
        ? storedByPath.get(`local/${aliasSlug}`) ||
          storedByPath.get(`members/${aliasSlug}`) ||
          storedByPath.get(`people/${aliasSlug}.md`)
        : undefined);
    if (aliasHit) return aliasHit;
  }
  return null;
}

/** Template / docs placeholder rows that must never appear in Settings. */
export function isBogusPresenceRosterEntry(
  name: string | null | undefined,
  personPath: string,
): boolean {
  const n = (name ?? "").trim().toLowerCase();
  if (n === "name") return true;
  return presencePersonSlug(personPath) === "name";
}

function indexStoredPresenceRows(
  stored: { personPath: string; ip: string | null; name?: string | null }[],
): {
  byPath: Map<string, StoredPresenceRow>;
  byName: Map<string, StoredPresenceRow>;
} {
  const byPath = new Map<string, StoredPresenceRow>();
  const byName = new Map<string, StoredPresenceRow>();
  for (const row of stored) {
    const path = normalizePersonPath(row.personPath);
    if (!path) continue;
    const entry: StoredPresenceRow = {
      personPath: path,
      ip: normalizeIp(row.ip),
      name: typeof row.name === "string" && row.name.trim() ? row.name.trim() : null,
    };
    byPath.set(path.toLowerCase(), entry);
    if (entry.name) byName.set(entry.name.toLowerCase(), entry);
    const fromPath = displayNameFromPersonPath(path).toLowerCase();
    if (fromPath && !byName.has(fromPath)) byName.set(fromPath, entry);
  }
  return { byPath, byName };
}

/** Merge eligible wiki people with stored mappings (aliases legacy path keys). */
export function mergePresencePeople(
  wikiPeople: {
    path: string;
    name: string;
    aliases?: string[];
  }[],
  stored: { personPath: string; ip: string | null; name?: string | null }[],
): PresenceDeviceMapping[] {
  const { byPath: storedByPath, byName: storedByName } =
    indexStoredPresenceRows(stored);

  const out: PresenceDeviceMapping[] = [];

  for (const p of wikiPeople) {
    const path = normalizePersonPath(p.path);
    if (!path) continue;
    if (isBogusPresenceRosterEntry(p.name, path)) continue;
    const storedRow = lookupStoredPresenceRow(
      path,
      p.name,
      storedByPath,
      storedByName,
      p.aliases ?? [],
    );
    out.push({
      personPath: path,
      name: p.name.trim() || storedRow?.name || displayNameFromPersonPath(path),
      ip: storedRow ? storedRow.ip : null,
    });
  }

  // Orphan rows are not shown once members.md is the roster source of truth,
  // but callers may still persist them (see preserveUnmappedPresenceDevices).

  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
}

/**
 * Keep legacy stored rows that still have an IP and were not remapped onto the
 * current members roster — so a later name/path fix can recover them.
 */
export function preserveUnmappedPresenceDevices(
  wikiMerged: PresenceDeviceMapping[],
  stored: { personPath: string; ip: string | null; name?: string | null }[],
): { personPath: string; ip: string | null; name: string | null }[] {
  const usedIps = new Set(
    wikiMerged.map((p) => p.ip).filter((ip): ip is string => Boolean(ip)),
  );
  const usedSlugs = new Set(wikiMerged.map((p) => presencePersonSlug(p.personPath)));
  const usedPaths = new Set(wikiMerged.map((p) => p.personPath.toLowerCase()));

  const leftovers: { personPath: string; ip: string | null; name: string | null }[] =
    [];
  for (const row of stored) {
    const path = normalizePersonPath(row.personPath);
    if (!path) continue;
    const name =
      typeof row.name === "string" && row.name.trim()
        ? row.name.trim()
        : displayNameFromPersonPath(path);
    if (isBogusPresenceRosterEntry(name, path)) continue;
    const ip = normalizeIp(row.ip);
    if (!ip) continue;
    if (usedIps.has(ip)) continue;
    if (usedPaths.has(path.toLowerCase())) continue;
    if (usedSlugs.has(presencePersonSlug(path))) continue;
    leftovers.push({
      personPath: path,
      ip,
      name,
    });
  }
  return leftovers;
}

/** Canonical devices list for disk: current members (+ any leftover IPs). */
export function devicesForPresenceStore(
  wikiMerged: PresenceDeviceMapping[],
  stored: { personPath: string; ip: string | null; name?: string | null }[],
): { personPath: string; ip: string | null; name: string | null }[] {
  const primary = wikiMerged
    .filter((p) => !isBogusPresenceRosterEntry(p.name, p.personPath))
    .map((p) => ({
      personPath: p.personPath,
      ip: p.ip,
      name: p.name,
    }));
  return [...primary, ...preserveUnmappedPresenceDevices(wikiMerged, stored)];
}

export function presenceDevicesNeedRewrite(
  stored: { personPath: string; ip: string | null; name?: string | null }[],
  next: { personPath: string; ip: string | null; name?: string | null }[],
): boolean {
  if (stored.length !== next.length) return true;
  const key = (d: { personPath: string; ip: string | null; name?: string | null }) =>
    `${normalizePersonPath(d.personPath) ?? ""}|${normalizeIp(d.ip) ?? ""}|${
      (typeof d.name === "string" && d.name.trim()) || ""
    }`;
  const a = stored.map(key).sort();
  const b = next.map(key).sort();
  return a.some((v, i) => v !== b[i]);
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
    // Ignore template placeholder rows if a stale client still POSTs them.
    if (isBogusPresenceRosterEntry(name, personPath)) {
      continue;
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
