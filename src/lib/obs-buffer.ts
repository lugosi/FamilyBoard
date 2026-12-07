/**
 * In-process + DATA_DIR ring buffer of recent `[fb-obs]` / `[fb-ux]` events.
 *
 * Agents and Master pull via GET /api/obs/recent or the board_observability_logs
 * agent tool — both return privacy-scrubbed rows (see obs-export.ts). Full
 * identity still goes to stdout for Docker grep only.
 */

import fs from "fs/promises";
import path from "path";
import { getDataDir } from "./data-dir";
import type { ObsEvent } from "./obs-format";
import {
  scrubObsEventForExport,
  scrubUxEventForExport,
  type ObsExportChannel,
  type ScrubbedObsEvent,
} from "./obs-export";
import type { UxEvent } from "./ux-format";

const STORE_FILE = "obs-ring.json";
const DEFAULT_CAPACITY = 400;
const MAX_CAPACITY = 2000;
const FLUSH_MS = 2_000;

type BufferedEntry = ScrubbedObsEvent;

type StoreFile = {
  version: 1;
  updatedAt: string;
  events: BufferedEntry[];
};

let ring: BufferedEntry[] = [];
let loaded = false;
let loadPromise: Promise<void> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let flushInFlight: Promise<void> | null = null;

function capacity(): number {
  const raw = process.env.BOARD_OBS_BUFFER;
  if (!raw?.trim()) return DEFAULT_CAPACITY;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 1) return DEFAULT_CAPACITY;
  return Math.min(MAX_CAPACITY, Math.round(n));
}

function storePath(): string {
  return path.join(getDataDir(), STORE_FILE);
}

function trimRing(): void {
  const max = capacity();
  if (ring.length > max) ring = ring.slice(-max);
}

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  if (!loadPromise) {
    loadPromise = (async () => {
      // Capture pushes that arrived while the disk read is in flight.
      const pending = ring.slice();
      let fromDisk: BufferedEntry[] = [];
      try {
        const raw = await fs.readFile(storePath(), "utf-8");
        const parsed = JSON.parse(raw) as StoreFile;
        if (parsed?.version === 1 && Array.isArray(parsed.events)) {
          fromDisk = parsed.events.filter(
            (e) =>
              e &&
              typeof e === "object" &&
              (e.channel === "obs" || e.channel === "ux") &&
              typeof e.ts === "string",
          );
        }
      } catch {
        /* missing or corrupt — start empty */
      }
      ring = [...fromDisk, ...pending];
      trimRing();
      loaded = true;
    })();
  }
  await loadPromise;
}

async function flushNow(): Promise<void> {
  await ensureLoaded();
  const payload: StoreFile = {
    version: 1,
    updatedAt: new Date().toISOString(),
    events: ring.slice(),
  };
  const file = storePath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(payload), "utf-8");
  await fs.rename(tmp, file);
}

function scheduleFlush(): void {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    flushInFlight = flushNow().catch((e) => {
      console.warn(
        "[fb-obs] ring buffer flush failed:",
        e instanceof Error ? e.message : e,
      );
    });
  }, FLUSH_MS);
  // Don't keep the event loop alive solely for a debounce timer.
  if (typeof flushTimer === "object" && flushTimer && "unref" in flushTimer) {
    flushTimer.unref();
  }
}

function push(entry: BufferedEntry): void {
  ring.push(entry);
  trimRing();
  void ensureLoaded().then(() => scheduleFlush());
}

/** Record a timing event (already decided as loggable). */
export function bufferObsEvent(
  event: ObsEvent,
  opts?: { ts?: string; slowMs?: number },
): void {
  push(scrubObsEventForExport(event, opts));
}

/** Record a UX event (already decided as loggable). */
export function bufferUxEvent(event: UxEvent, opts?: { ts?: string }): void {
  push(scrubUxEventForExport(event, opts));
}

export type ListObsBufferOpts = {
  limit?: number;
  channel?: ObsExportChannel | "all";
  /** For obs rows: keep only matching outcome (api) or slow/failed board.poll. */
  outcome?: "ok" | "slow" | "error" | "skip";
};

function matchesOutcome(row: ScrubbedObsEvent, outcome: string): boolean {
  if (row.channel !== "obs") return false;
  if (row.kind === "api") return row.outcome === outcome;
  if (outcome === "slow") return row.slow;
  if (outcome === "error") return row.failed;
  if (outcome === "ok") return !row.slow && !row.failed;
  return false;
}

/** Newest-last slice of scrubbed events (already safe for chat / API). */
export async function listObsBuffer(
  opts: ListObsBufferOpts = {},
): Promise<{ events: ScrubbedObsEvent[]; total: number; capacity: number }> {
  await ensureLoaded();
  if (flushInFlight) {
    try {
      await flushInFlight;
    } catch {
      /* ignore */
    }
  }
  const channel = opts.channel ?? "all";
  const outcome = opts.outcome;
  let filtered = ring;
  if (channel === "obs" || channel === "ux") {
    filtered = filtered.filter((e) => e.channel === channel);
  }
  if (outcome) {
    filtered = filtered.filter((e) => matchesOutcome(e, outcome));
  }
  const limRaw = opts.limit ?? 40;
  const limit = Math.max(1, Math.min(200, Math.round(Number(limRaw) || 40)));
  const events = filtered.slice(-limit);
  return { events, total: filtered.length, capacity: capacity() };
}

/** Test helper — reset in-memory state (does not delete DATA_DIR file). */
export function resetObsBufferForTests(): void {
  ring = [];
  loaded = true;
  if (flushTimer) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
}
