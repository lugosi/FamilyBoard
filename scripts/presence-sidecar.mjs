#!/usr/bin/env node
/**
 * TrueNAS / LAN Wi‑Fi presence sidecar for FamilyBoard.
 *
 * Reads phone IP mappings from DATA_DIR/presence-devices.json (same volume as
 * the FamilyBoard container), probes each IP (TCP connect, then ICMP ping),
 * and POSTs results to FamilyBoard.
 *
 * Env:
 *   PRESENCE_API_URL          FamilyBoard base URL (default http://127.0.0.1:3000)
 *   PRESENCE_REPORT_TOKEN     Optional; must match FamilyBoard PRESENCE_REPORT_TOKEN
 *   PRESENCE_DEVICES_FILE     Path to presence-devices.json (default ./data/presence-devices.json)
 *   PRESENCE_INTERVAL_MS      Probe interval (default 60000)
 *   PRESENCE_CONNECT_TIMEOUT_MS  TCP probe timeout (default 1500)
 *
 * Example (compose companion with host networking):
 *   network_mode: host
 *   volumes: [ "/mnt/.../familyboard-data:/data:ro" ]
 *   environment:
 *     PRESENCE_API_URL: http://127.0.0.1:3000
 *     PRESENCE_DEVICES_FILE: /data/presence-devices.json
 *     PRESENCE_REPORT_TOKEN: ...
 *
 * Run: node scripts/presence-sidecar.mjs
 */

import fs from "node:fs/promises";
import net from "node:net";
import { spawn } from "node:child_process";

const API_URL = (process.env.PRESENCE_API_URL || "http://127.0.0.1:3000").replace(
  /\/$/,
  "",
);
const TOKEN = process.env.PRESENCE_REPORT_TOKEN?.trim() || "";
const DEVICES_FILE =
  process.env.PRESENCE_DEVICES_FILE || "./data/presence-devices.json";
const INTERVAL_MS = Math.max(
  10_000,
  Number(process.env.PRESENCE_INTERVAL_MS || 60_000) || 60_000,
);
const CONNECT_MS = Math.max(
  300,
  Number(process.env.PRESENCE_CONNECT_TIMEOUT_MS || 1500) || 1500,
);

/** Ports phones sometimes answer while Wi‑Fi is up (best-effort). */
const PROBE_PORTS = [62078, 5223, 443, 80];

async function readDevices() {
  try {
    const raw = await fs.readFile(DEVICES_FILE, "utf-8");
    const parsed = JSON.parse(raw);
    const devices = Array.isArray(parsed?.devices) ? parsed.devices : [];
    return devices
      .map((d) => ({
        personPath: typeof d.personPath === "string" ? d.personPath : null,
        ip: typeof d.ip === "string" && d.ip.trim() ? d.ip.trim() : null,
      }))
      .filter((d) => d.ip);
  } catch (e) {
    if (e && e.code === "ENOENT") return [];
    throw e;
  }
}

function tcpReachable(ip, port, timeoutMs) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: ip, port });
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(timeoutMs);
    socket.on("connect", () => finish(true));
    socket.on("timeout", () => finish(false));
    socket.on("error", () => finish(false));
  });
}

function pingReachable(ip, timeoutMs) {
  return new Promise((resolve) => {
    const child = spawn("ping", ["-c", "1", "-W", String(Math.ceil(timeoutMs / 1000)), ip], {
      stdio: "ignore",
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve(false);
    }, timeoutMs + 500);
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
  });
}

async function probeIp(ip) {
  for (const port of PROBE_PORTS) {
    if (await tcpReachable(ip, port, CONNECT_MS)) return true;
  }
  return pingReachable(ip, CONNECT_MS);
}

async function report(sightings) {
  const headers = { "Content-Type": "application/json" };
  if (TOKEN) headers["x-presence-token"] = TOKEN;
  const res = await fetch(`${API_URL}/api/presence/report`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      source: "wifi-ping",
      checkedAt: new Date().toISOString(),
      sightings,
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`report ${res.status}: ${text.slice(0, 200)}`);
  }
  return text;
}

async function tick() {
  const devices = await readDevices();
  if (!devices.length) {
    console.log(`[presence] no mapped IPs in ${DEVICES_FILE}`);
    return;
  }
  const sightings = [];
  for (const d of devices) {
    const reachable = await probeIp(d.ip);
    sightings.push({
      ip: d.ip,
      personPath: d.personPath,
      reachable,
      at: new Date().toISOString(),
    });
    console.log(`[presence] ${d.ip} ${reachable ? "up" : "down"}`);
  }
  await report(sightings);
  console.log(`[presence] reported ${sightings.length} device(s)`);
}

async function main() {
  console.log(
    `[presence] sidecar → ${API_URL} devices=${DEVICES_FILE} every ${INTERVAL_MS}ms`,
  );
  for (;;) {
    try {
      await tick();
    } catch (e) {
      console.error(`[presence] ${e instanceof Error ? e.message : e}`);
    }
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

main();
