import {
  applyPresenceReport,
  DEFAULT_AWAY_AFTER_MS,
  emptyPresenceSnapshot,
  formatPresenceSummary,
  mergePresencePeople,
  normalizePresenceDevicesPut,
  type PresenceDeviceMapping,
  type PresenceReportSighting,
  type PresenceSnapshot,
} from "./presence-format";
import {
  readPresenceState,
  readStoredPresenceDevices,
  writePresenceState,
  writeStoredPresenceDevices,
} from "./presence-store";
import { isPresenceEligibleWikiPerson } from "./presence-eligible";
import { isWikilmGithubConfigured, loadWikiPages } from "./wikilm-github";

export {
  DEFAULT_AWAY_AFTER_MS,
  formatPresenceSummary,
  type PresenceDeviceMapping,
  type PresenceSnapshot,
};
export { isPresenceEligibleWikiPerson } from "./presence-eligible";

export function getPresenceReportToken(): string | null {
  return process.env.PRESENCE_REPORT_TOKEN?.trim() || null;
}

/** True when Authorization Bearer or x-presence-token matches env (or env unset). */
export function presenceReportAuthorized(request: Request): boolean {
  const expected = getPresenceReportToken();
  if (!expected) return true;
  const header =
    request.headers.get("x-presence-token")?.trim() ||
    request.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() ||
    "";
  return header === expected;
}

export async function listWikiPresencePeople(): Promise<
  { path: string; name: string }[]
> {
  if (!isWikilmGithubConfigured()) return [];
  try {
    const pages = await loadWikiPages();
    const out: { path: string; name: string }[] = [];
    for (const page of pages) {
      if (!page.path.toLowerCase().startsWith("people/")) continue;
      if (!page.path.toLowerCase().endsWith(".md")) continue;
      // Skip nested topic pages under people/ (only top-level person files).
      const rest = page.path.slice("people/".length);
      if (rest.includes("/")) continue;
      if (!isPresenceEligibleWikiPerson(page.content)) continue;
      out.push({
        path: page.path,
        name:
          page.title ||
          page.path.replace(/^people\//i, "").replace(/\.md$/i, ""),
      });
    }
    out.sort((a, b) => a.name.localeCompare(b.name));
    return out;
  } catch {
    return [];
  }
}

export async function getPresenceDeviceMappings(): Promise<{
  people: PresenceDeviceMapping[];
  wikiConfigured: boolean;
  awayAfterMs: number;
}> {
  const wikiConfigured = isWikilmGithubConfigured();
  const [wiki, stored] = await Promise.all([
    listWikiPresencePeople(),
    readStoredPresenceDevices(),
  ]);
  return {
    people: mergePresencePeople(wiki, stored.devices),
    wikiConfigured,
    awayAfterMs: stored.awayAfterMs ?? DEFAULT_AWAY_AFTER_MS,
  };
}

export async function savePresenceDeviceMappings(
  body: unknown,
): Promise<
  | { ok: true; people: PresenceDeviceMapping[]; awayAfterMs: number }
  | { ok: false; error: string; status: number }
> {
  const normalized = normalizePresenceDevicesPut(body);
  if (!normalized.ok) {
    return { ok: false, error: normalized.error, status: normalized.status };
  }
  const awayAfterMs =
    body &&
    typeof body === "object" &&
    typeof (body as { awayAfterMs?: unknown }).awayAfterMs === "number"
      ? Math.floor((body as { awayAfterMs: number }).awayAfterMs)
      : undefined;
  if (awayAfterMs != null && awayAfterMs < 60_000) {
    return {
      ok: false,
      error: "awayAfterMs must be at least 60000 (1 minute)",
      status: 400,
    };
  }
  await writeStoredPresenceDevices(normalized.devices, awayAfterMs);
  const next = await getPresenceDeviceMappings();
  // Recompute snapshot names/membership without wiping lastSeen.
  await refreshPresenceMembership();
  return { ok: true, people: next.people, awayAfterMs: next.awayAfterMs };
}

/** Drop unmapped people from state; keep lastSeen for still-tracked ones. */
async function refreshPresenceMembership(): Promise<PresenceSnapshot> {
  const { people: devices, awayAfterMs } = await getPresenceDeviceMappings();
  const prior = await readPresenceState();
  const tracked = devices.filter((d) => d.ip);
  if (!tracked.length) {
    return writePresenceState(emptyPresenceSnapshot(awayAfterMs));
  }
  const snap = applyPresenceReport({
    devices: tracked,
    priorPeople: prior.people,
    sightings: [],
    source: prior.source,
    awayAfterMs,
  });
  return writePresenceState(snap);
}

export async function fetchPresenceSnapshot(): Promise<PresenceSnapshot> {
  const { people: devices, awayAfterMs } = await getPresenceDeviceMappings();
  const tracked = devices.filter((d) => d.ip);
  if (!tracked.length) {
    return emptyPresenceSnapshot(awayAfterMs);
  }
  const prior = await readPresenceState();
  // Re-evaluate home/away against the clock even if no fresh report arrived.
  const snap = applyPresenceReport({
    devices: tracked,
    priorPeople: prior.people,
    sightings: [],
    source: prior.source,
    awayAfterMs,
  });
  // Preserve updatedAt from last report unless hysteresis flipped someone.
  const membershipChanged =
    snap.people.length !== prior.people.length ||
    snap.people.some((p, i) => {
      const q = prior.people[i];
      return !q || p.personPath !== q.personPath || p.home !== q.home;
    });
  if (!membershipChanged && prior.updatedAt) {
    return { ...snap, updatedAt: prior.updatedAt, source: prior.source };
  }
  if (membershipChanged) {
    return writePresenceState({
      ...snap,
      updatedAt: prior.updatedAt ?? snap.updatedAt,
      source: prior.source,
    });
  }
  return snap;
}

export async function ingestPresenceReport(body: unknown): Promise<
  | { ok: true; snapshot: PresenceSnapshot }
  | { ok: false; error: string; status: number }
> {
  if (!body || typeof body !== "object") {
    return { ok: false, error: "Expected JSON object", status: 400 };
  }
  const o = body as {
    source?: unknown;
    sightings?: unknown;
    seen?: unknown;
    checkedAt?: unknown;
  };

  const sightings: PresenceReportSighting[] = [];
  if (Array.isArray(o.sightings)) {
    for (const row of o.sightings) {
      if (!row || typeof row !== "object") continue;
      const r = row as {
        ip?: unknown;
        personPath?: unknown;
        reachable?: unknown;
        at?: unknown;
      };
      sightings.push({
        ip: typeof r.ip === "string" ? r.ip : null,
        personPath: typeof r.personPath === "string" ? r.personPath : null,
        reachable: Boolean(r.reachable),
        at: typeof r.at === "string" ? r.at : null,
      });
    }
  } else if (Array.isArray(o.seen)) {
    // Convenience: list of reachable IPs (or personPaths).
    for (const item of o.seen) {
      if (typeof item !== "string") continue;
      const looksIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(item.trim());
      sightings.push({
        ip: looksIp ? item : null,
        personPath: looksIp ? null : item,
        reachable: true,
        at: typeof o.checkedAt === "string" ? o.checkedAt : null,
      });
    }
  } else {
    return {
      ok: false,
      error: "Provide sightings[] or seen[] (reachable IPs)",
      status: 400,
    };
  }

  const { people: devices, awayAfterMs } = await getPresenceDeviceMappings();
  const tracked = devices.filter((d) => d.ip);
  if (!tracked.length) {
    return {
      ok: false,
      error: "No people mapped to IPs yet (Settings → Who’s home)",
      status: 400,
    };
  }

  // Mark unlisted tracked IPs as not reachable this cycle.
  const reportedIps = new Set(
    sightings
      .map((s) => s.ip?.trim())
      .filter((ip): ip is string => Boolean(ip)),
  );
  const reportedPaths = new Set(
    sightings
      .map((s) => s.personPath?.toLowerCase())
      .filter((p): p is string => Boolean(p)),
  );
  for (const d of tracked) {
    const covered =
      (d.ip && reportedIps.has(d.ip)) ||
      reportedPaths.has(d.personPath.toLowerCase());
    if (!covered) {
      sightings.push({
        ip: d.ip,
        personPath: d.personPath,
        reachable: false,
        at: typeof o.checkedAt === "string" ? o.checkedAt : null,
      });
    }
  }

  const prior = await readPresenceState();
  const snapshot = applyPresenceReport({
    devices: tracked,
    priorPeople: prior.people,
    sightings,
    source: typeof o.source === "string" ? o.source : "wifi-ping",
    awayAfterMs,
  });
  await writePresenceState(snapshot);
  return { ok: true, snapshot };
}

export async function presenceConfigured(): Promise<boolean> {
  const { people } = await getPresenceDeviceMappings();
  return people.some((p) => p.ip);
}
