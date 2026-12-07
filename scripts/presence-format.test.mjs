import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPresenceReport,
  DEFAULT_AWAY_AFTER_MS,
  devicesForPresenceStore,
  formatPresenceSummary,
  isBogusPresenceRosterEntry,
  isValidIpv4,
  localPersonPathFromName,
  mergePresencePeople,
  normalizeIp,
  normalizePersonPath,
  normalizePresenceDevicesPut,
  preserveUnmappedPresenceDevices,
} from "../src/lib/presence-format.ts";
test("normalizePersonPath accepts people, local, and members paths", () => {
  assert.equal(normalizePersonPath("people/caroline.md"), "people/caroline.md");
  assert.equal(normalizePersonPath("Caroline"), "people/Caroline.md");
  assert.equal(normalizePersonPath("local/caroline"), "local/caroline");
  assert.equal(normalizePersonPath("members/hugo"), "members/hugo");
  assert.equal(localPersonPathFromName("Hugo"), "local/hugo");
  assert.equal(normalizePersonPath("../evil"), null);
  assert.equal(normalizePersonPath("people/a/b.md"), null);
});

test("normalizeIp and isValidIpv4", () => {
  assert.equal(normalizeIp("192.168.1.51"), "192.168.1.51");
  assert.equal(normalizeIp("None"), null);
  assert.equal(normalizeIp(""), null);
  assert.equal(isValidIpv4("10.0.0.1"), true);
  assert.equal(isValidIpv4("999.1.1.1"), false);
});

test("normalizePresenceDevicesPut rejects duplicate IPs", () => {
  const bad = normalizePresenceDevicesPut({
    devices: [
      { personPath: "people/a.md", ip: "192.168.1.10" },
      { personPath: "people/b.md", ip: "192.168.1.10" },
    ],
  });
  assert.equal(bad.ok, false);
  assert.match(bad.error, /already assigned/);

  const good = normalizePresenceDevicesPut({
    devices: [
      { personPath: "people/a.md", ip: "192.168.1.10" },
      { personPath: "people/b.md", ip: null },
    ],
  });
  assert.equal(good.ok, true);
  assert.equal(good.ok && good.devices.length, 2);
});

test("mergePresencePeople overlays stored IPs and aliases local→members slugs", () => {
  const people = mergePresencePeople(
    [
      { path: "members/caro", name: "Caro" },
      { path: "members/hugo", name: "Hugo" },
    ],
    [
      { personPath: "members/caro", ip: "192.168.1.51", name: "Caro" },
      { personPath: "local/hugo", ip: "192.168.1.52", name: "Hugo" },
    ],
  );
  assert.equal(people.find((p) => p.name === "Caro")?.ip, "192.168.1.51");
  assert.equal(people.find((p) => p.name === "Hugo")?.ip, "192.168.1.52");
  assert.equal(people.find((p) => p.name === "Hugo")?.personPath, "members/hugo");
  assert.equal(people.length, 2);
});

test("mergePresencePeople aliases legacy people/*.md keys onto members/*", () => {
  const people = mergePresencePeople(
    [
      { path: "members/hugo", name: "Hugo" },
      { path: "members/elliott", name: "Elliott" },
    ],
    [
      { personPath: "people/hugo.md", ip: "192.168.1.10", name: "Hugo" },
      { personPath: "people/elliott.md", ip: "192.168.1.11" },
    ],
  );
  assert.equal(people.find((p) => p.name === "Hugo")?.ip, "192.168.1.10");
  assert.equal(people.find((p) => p.name === "Elliott")?.ip, "192.168.1.11");
  assert.equal(people.every((p) => p.personPath.startsWith("members/")), true);
});

test("mergePresencePeople can rematch by stored display name", () => {
  const people = mergePresencePeople(
    [{ path: "members/caro", name: "Caro" }],
    [{ personPath: "people/caroline.md", ip: "192.168.1.51", name: "Caro" }],
  );
  assert.equal(people.find((p) => p.name === "Caro")?.ip, "192.168.1.51");
});

test("mergePresencePeople rematches Caroline via (Caro) nickname alias", () => {
  const people = mergePresencePeople(
    [{ path: "members/caroline", name: "Caroline", aliases: ["Caro"] }],
    [{ personPath: "members/caro", ip: "192.168.86.10", name: "Caro" }],
  );
  assert.equal(people.find((p) => p.name === "Caroline")?.ip, "192.168.86.10");
  assert.equal(
    people.find((p) => p.name === "Caroline")?.personPath,
    "members/caroline",
  );
});

test("mergePresencePeople drops bogus Name roster rows", () => {
  const people = mergePresencePeople(
    [
      { path: "members/name", name: "Name" },
      { path: "members/rose", name: "Rose" },
    ],
    [
      { personPath: "members/name", ip: null, name: "Name" },
      { personPath: "members/rose", ip: "192.168.86.184", name: "Rose" },
    ],
  );
  assert.equal(people.length, 1);
  assert.equal(people[0].name, "Rose");
  assert.equal(isBogusPresenceRosterEntry("Name", "members/name"), true);
});

test("normalizePresenceDevicesPut skips Name placeholder rows", () => {
  const result = normalizePresenceDevicesPut({
    devices: [
      { personPath: "members/name", name: "Name", ip: null },
      { personPath: "members/hugo", name: "Hugo", ip: "192.168.1.10" },
    ],
  });
  assert.equal(result.ok, true);
  if (!result.ok) return;
  assert.equal(result.devices.length, 1);
  assert.equal(result.devices[0].personPath, "members/hugo");
});

test("preserveUnmappedPresenceDevices keeps leftover IPs", () => {
  const merged = [
    { personPath: "members/hugo", name: "Hugo", ip: "192.168.1.10" },
  ];
  const stored = [
    { personPath: "people/hugo.md", ip: "192.168.1.10", name: "Hugo" },
    { personPath: "local/guest-phone", ip: "192.168.1.99", name: "Guest" },
  ];
  const leftovers = preserveUnmappedPresenceDevices(merged, stored);
  assert.equal(leftovers.length, 1);
  assert.equal(leftovers[0].ip, "192.168.1.99");
  const next = devicesForPresenceStore(merged, stored);
  assert.equal(next.some((d) => d.personPath === "members/hugo"), true);
  assert.equal(next.some((d) => d.ip === "192.168.1.99"), true);
});

test("applyPresenceReport uses away hysteresis", () => {
  const devices = [
    { personPath: "people/a.md", name: "A", ip: "10.0.0.1" },
    { personPath: "people/b.md", name: "B", ip: "10.0.0.2" },
  ];
  const t0 = Date.parse("2026-12-02T19:00:00.000Z");
  const first = applyPresenceReport({
    devices,
    priorPeople: [],
    sightings: [{ ip: "10.0.0.1", reachable: true }],
    nowMs: t0,
    awayAfterMs: DEFAULT_AWAY_AFTER_MS,
  });
  assert.equal(first.homeCount, 1);
  assert.equal(first.people.find((p) => p.name === "A")?.home, true);
  assert.equal(first.people.find((p) => p.name === "B")?.home, false);

  // 5 minutes later, A not seen this cycle — still home within 12 min window.
  const mid = applyPresenceReport({
    devices,
    priorPeople: first.people,
    sightings: [{ ip: "10.0.0.1", reachable: false }],
    nowMs: t0 + 5 * 60 * 1000,
  });
  assert.equal(mid.people.find((p) => p.name === "A")?.home, true);

  // 13 minutes later — away.
  const late = applyPresenceReport({
    devices,
    priorPeople: first.people,
    sightings: [{ ip: "10.0.0.1", reachable: false }],
    nowMs: t0 + 13 * 60 * 1000,
  });
  assert.equal(late.people.find((p) => p.name === "A")?.home, false);
});

test("formatPresenceSummary", () => {
  assert.match(formatPresenceSummary({
    updatedAt: null,
    source: null,
    people: [],
    homeCount: 0,
    awayCount: 0,
    trackedCount: 0,
    awayAfterMs: DEFAULT_AWAY_AFTER_MS,
  }), /No phones mapped/);
});
