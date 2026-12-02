import test from "node:test";
import assert from "node:assert/strict";
import {
  applyPresenceReport,
  DEFAULT_AWAY_AFTER_MS,
  formatPresenceSummary,
  isValidIpv4,
  localPersonPathFromName,
  mergePresencePeople,
  normalizeIp,
  normalizePersonPath,
  normalizePresenceDevicesPut,
} from "../src/lib/presence-format.ts";
import {
  extractSlackUserIdFromPage,
  parseFrontmatter,
} from "../src/lib/wiki-format.ts";

/** Mirrors src/lib/presence-eligible.ts for node --test (no extensionless imports). */
function isPresenceEligibleWikiPerson(content) {
  if (extractSlackUserIdFromPage(content)) return true;
  const parsed = parseFrontmatter(content);
  const tags = parsed.meta.tags ?? [];
  if (
    tags.some((t) =>
      ["person", "member", "family-member", "presence"].includes(t),
    )
  ) {
    return true;
  }
  return /^---[\s\S]*?\npresence:\s*(?:true|yes|1|on)\s*(?:\n|$)/im.test(content);
}

test("normalizePersonPath accepts people and local paths", () => {
  assert.equal(normalizePersonPath("people/caroline.md"), "people/caroline.md");
  assert.equal(normalizePersonPath("Caroline"), "people/Caroline.md");
  assert.equal(normalizePersonPath("local/caroline"), "local/caroline");
  assert.equal(localPersonPathFromName("Hugo"), "local/hugo");
  assert.equal(normalizePersonPath("../evil"), null);
  assert.equal(normalizePersonPath("people/a/b.md"), null);
});

test("isPresenceEligibleWikiPerson requires slack or presence opt-in", () => {
  assert.equal(
    isPresenceEligibleWikiPerson("---\ntitle: Bounty (Cat)\n---\n# Cat\n"),
    false,
  );
  assert.equal(
    isPresenceEligibleWikiPerson("---\ntitle: Family Members\n---\n"),
    false,
  );
  assert.equal(
    isPresenceEligibleWikiPerson("---\ntitle: Caroline\nslack: U012ABCDEF\n---\n"),
    true,
  );
  assert.equal(
    isPresenceEligibleWikiPerson("---\ntitle: Hugo\npresence: true\n---\n"),
    true,
  );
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

test("mergePresencePeople overlays stored IPs and keeps freeform rows", () => {
  const people = mergePresencePeople(
    [
      { path: "people/maya.md", name: "Maya" },
      { path: "people/caroline.md", name: "Caroline" },
    ],
    [
      { personPath: "people/caroline.md", ip: "192.168.1.51", name: "Caroline" },
      { personPath: "local/hugo", ip: "192.168.1.52", name: "Hugo" },
    ],
  );
  assert.equal(people.find((p) => p.name === "Caroline")?.ip, "192.168.1.51");
  assert.equal(people.find((p) => p.name === "Maya")?.ip, null);
  assert.equal(people.find((p) => p.name === "Hugo")?.personPath, "local/hugo");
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
