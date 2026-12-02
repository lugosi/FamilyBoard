/**
 * In-process LAN probes for who's-home.
 * Same idea as Hue: FamilyBoard already reaches home-LAN devices from the
 * TrueNAS container; no separate sidecar required.
 */

import net from "node:net";
import { spawn } from "node:child_process";
import {
  getPresenceDeviceMappings,
  ingestPresenceReport,
} from "./presence";

const DEFAULT_INTERVAL_MS = 60_000;
const CONNECT_MS = 1_500;
/** Ports phones sometimes answer while associated to Wi‑Fi. */
const PROBE_PORTS = [62078, 5223, 443, 80];

/** Kill-switch: PRESENCE_PROBE_ENABLED=0 disables the in-app ticker. */
export function isPresenceProbeEnabled(): boolean {
  const raw = process.env.PRESENCE_PROBE_ENABLED?.trim().toLowerCase();
  if (raw === "0" || raw === "false" || raw === "off" || raw === "no") {
    return false;
  }
  return true;
}

function tcpReachable(ip: string, port: number, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host: ip, port });
    let done = false;
    const finish = (ok: boolean) => {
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

function pingReachable(ip: string, timeoutMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    const child = spawn(
      "ping",
      ["-c", "1", "-W", String(Math.max(1, Math.ceil(timeoutMs / 1000))), ip],
      { stdio: "ignore" },
    );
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

export async function probeIp(ip: string): Promise<boolean> {
  for (const port of PROBE_PORTS) {
    if (await tcpReachable(ip, port, CONNECT_MS)) return true;
  }
  return pingReachable(ip, CONNECT_MS);
}

/** One probe cycle for all mapped IPs. No-op when nothing is mapped. */
export async function tickPresenceProbe(): Promise<void> {
  if (!isPresenceProbeEnabled()) return;
  const { people } = await getPresenceDeviceMappings();
  const tracked = people.filter((p) => p.ip);
  if (!tracked.length) return;

  const sightings = [];
  for (const d of tracked) {
    const ip = d.ip!;
    const reachable = await probeIp(ip);
    sightings.push({
      ip,
      personPath: d.personPath,
      reachable,
      at: new Date().toISOString(),
    });
  }

  const result = await ingestPresenceReport({
    source: "wifi-ping-inapp",
    checkedAt: new Date().toISOString(),
    sightings,
  });
  if (!result.ok) {
    console.warn(`[presence] probe ingest failed: ${result.error}`);
    return;
  }
  const home = result.snapshot.homeCount;
  const away = result.snapshot.awayCount;
  console.log(`[presence] probed ${tracked.length} · home ${home} · away ${away}`);
}

export function getPresenceProbeIntervalMs(): number {
  const n = Number(process.env.PRESENCE_PROBE_INTERVAL_MS);
  if (Number.isFinite(n) && n >= 15_000) return Math.floor(n);
  return DEFAULT_INTERVAL_MS;
}
