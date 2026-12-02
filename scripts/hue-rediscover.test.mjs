import assert from "node:assert/strict";
import { test } from "node:test";

import {
  formatHueError,
  HueError,
  isHueNetworkFailure,
  pickHueBridgeCandidates,
  resolveHueBridgeIpWith,
} from "../src/lib/hue-discover.ts";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function memoryStore(initial = {}, envIp = null) {
  let file = { ...initial };
  return {
    store: {
      read: async () => ({ ...file }),
      write: async (next) => {
        file = { ...next };
      },
      envIp: () => envIp,
    },
    getFile: () => file,
    setEnvIp(next) {
      envIp = next;
    },
  };
}

test("pickHueBridgeCandidates prefers cached IP over stale env and dedupes", () => {
  assert.deepEqual(
    pickHueBridgeCandidates({
      cachedIp: "192.168.1.82",
      envIp: "192.168.1.50",
      discoveredIps: ["192.168.1.82", "192.168.1.90"],
    }),
    ["192.168.1.82", "192.168.1.50", "192.168.1.90"],
  );
  assert.deepEqual(
    pickHueBridgeCandidates({ envIp: "192.168.1.50", discoveredIps: ["192.168.1.50"] }),
    ["192.168.1.50"],
  );
});

test("isHueNetworkFailure recognizes abort and connection failures", () => {
  assert.equal(isHueNetworkFailure(new HueError("unreachable", "down")), true);
  assert.equal(isHueNetworkFailure(Object.assign(new Error("boom"), { name: "AbortError" })), true);
  assert.equal(isHueNetworkFailure(new Error("fetch failed")), true);
  assert.equal(isHueNetworkFailure(new Error("ECONNREFUSED")), true);
  assert.equal(isHueNetworkFailure(new HueError("unauthorized", "nope")), false);
  assert.equal(isHueNetworkFailure(new Error("bad bri")), false);
});

test("formatHueError appends actionable hints", () => {
  assert.equal(
    formatHueError(
      new HueError("unreachable", "Could not reach the Hue bridge.", "Tap Find bridge."),
    ),
    "Could not reach the Hue bridge. Tap Find bridge.",
  );
});

test("resolveHueBridgeIpWith rediscovers when cached IP is dead and replaces the cache", async () => {
  const { store, getFile } = memoryStore(
    {
      username: "family-user",
      bridgeIp: "192.168.1.50",
      bridgeId: "001788fffeabcdef",
    },
    "192.168.1.50",
  );

  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    if (String(url).includes("192.168.1.50")) {
      throw Object.assign(new Error("fetch failed"), { name: "TypeError" });
    }
    if (String(url).startsWith("https://discovery.meethue.com")) {
      return jsonResponse([
        { id: "001788fffeabcdef", internalipaddress: "192.168.1.82" },
      ]);
    }
    if (String(url).includes("192.168.1.82/api/config")) {
      return jsonResponse({ bridgeid: "001788FFFEABCDEF", name: "Hue Bridge" });
    }
    throw new Error(`unexpected fetch ${url}`);
  };

  const ip = await resolveHueBridgeIpWith({ ...store, fetchImpl });
  assert.equal(ip, "192.168.1.82");
  assert.ok(calls.some((u) => u.includes("discovery.meethue.com")));

  const saved = getFile();
  assert.equal(saved.bridgeIp, "192.168.1.82");
  assert.equal(saved.bridgeId, "001788fffeabcdef");
  assert.equal(saved.username, "family-user");
});

test("resolveHueBridgeIpWith forceRediscover skips stale cache and uses discovery", async () => {
  const { store, getFile } = memoryStore(
    { username: "family-user", bridgeIp: "192.168.1.50" },
    null,
  );

  const fetchImpl = async (url) => {
    const u = String(url);
    if (u.includes("192.168.1.50")) {
      throw new Error("should not probe cached IP when forceRediscover");
    }
    if (u.startsWith("https://discovery.meethue.com")) {
      return jsonResponse([{ id: "aabbcc", internalipaddress: "192.168.1.82" }]);
    }
    if (u.includes("192.168.1.82/api/config")) {
      return jsonResponse({ bridgeid: "AABBCC", name: "Hue Bridge" });
    }
    throw new Error(`unexpected fetch ${u}`);
  };

  const ip = await resolveHueBridgeIpWith(
    { ...store, fetchImpl },
    { forceRediscover: true },
  );
  assert.equal(ip, "192.168.1.82");
  assert.equal(getFile().bridgeIp, "192.168.1.82");
});

test("resolveHueBridgeIpWith throws actionable error and clears bad cache", async () => {
  const { store, getFile } = memoryStore(
    { username: "family-user", bridgeIp: "192.168.1.50" },
    null,
  );

  const fetchImpl = async () => {
    throw Object.assign(new Error("fetch failed"), { name: "TypeError" });
  };

  await assert.rejects(
    () => resolveHueBridgeIpWith({ ...store, fetchImpl }),
    (err) => {
      assert.ok(err instanceof HueError);
      assert.equal(err.code, "unreachable");
      assert.match(err.hint ?? "", /Find bridge/);
      return true;
    },
  );

  const saved = getFile();
  assert.equal(saved.bridgeIp, undefined);
  assert.equal(saved.username, "family-user");
});
