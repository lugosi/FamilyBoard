/** Client-safe board observability helpers (no Node fs / env). */

export const FB_OBS_PREFIX = "[fb-obs]";

/** Default slow threshold (ms). Server may override via BOARD_OBS_SLOW_MS. */
export const DEFAULT_OBS_SLOW_MS = 3000;

export type ObsOutcome = "ok" | "slow" | "error" | "skip";

export type ObsPart = {
  name: string;
  ms: number;
  status: number;
  outcome: ObsOutcome;
  err?: string;
};

export type BoardObsPayload = {
  kind: "board.poll";
  totalMs: number;
  parts: ObsPart[];
  /** Wall / browser hint (optional). */
  source?: string;
};

export type ApiObsEvent = {
  kind: "api";
  route: string;
  ms: number;
  status: number;
  outcome: ObsOutcome;
  err?: string;
};

export type ObsEvent = BoardObsPayload | ApiObsEvent;

export function classifyObsOutcome(
  status: number,
  ms: number,
  slowMs: number = DEFAULT_OBS_SLOW_MS,
): ObsOutcome {
  if (status === 501) return "skip";
  if (status === 0 || status >= 400) return "error";
  if (ms >= slowMs) return "slow";
  return "ok";
}

export function shouldLogObsEvent(
  outcome: ObsOutcome,
  mode: string | undefined | null,
): boolean {
  const m = (mode ?? "1").trim().toLowerCase();
  if (m === "0" || m === "off" || m === "false") return false;
  if (m === "slow" || m === "errors") {
    return outcome === "slow" || outcome === "error";
  }
  if (m === "all" || m === "verbose") return true;
  // Default ("1" / unset): log ok/slow/error; skip 501 noise.
  return outcome !== "skip";
}

export function boardPollFlags(parts: ObsPart[]): {
  slow: boolean;
  failed: boolean;
  slowNames: string[];
  failedNames: string[];
} {
  const slowNames = parts.filter((p) => p.outcome === "slow").map((p) => p.name);
  const failedNames = parts
    .filter((p) => p.outcome === "error")
    .map((p) => p.name);
  return {
    slow: slowNames.length > 0,
    failed: failedNames.length > 0,
    slowNames,
    failedNames,
  };
}

/** One greppable JSON line (prefix + JSON). */
export function formatObsLine(
  event: ObsEvent,
  slowMs: number = DEFAULT_OBS_SLOW_MS,
  ts: string = new Date().toISOString(),
): string {
  if (event.kind === "board.poll") {
    const flags = boardPollFlags(event.parts);
    return `${FB_OBS_PREFIX} ${JSON.stringify({
      ts,
      kind: event.kind,
      totalMs: event.totalMs,
      slowMs,
      slow: flags.slow,
      failed: flags.failed,
      slowNames: flags.slowNames,
      failedNames: flags.failedNames,
      source: event.source ?? null,
      parts: event.parts,
    })}`;
  }
  return `${FB_OBS_PREFIX} ${JSON.stringify({
    ts,
    kind: event.kind,
    route: event.route,
    ms: event.ms,
    status: event.status,
    outcome: event.outcome,
    slowMs,
    err: event.err ?? null,
  })}`;
}

export function parseBoardObsPayload(raw: unknown): BoardObsPayload | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (o.kind !== "board.poll") return null;
  if (typeof o.totalMs !== "number" || !Number.isFinite(o.totalMs)) return null;
  if (!Array.isArray(o.parts)) return null;
  const parts: ObsPart[] = [];
  for (const p of o.parts) {
    if (!p || typeof p !== "object") continue;
    const row = p as Record<string, unknown>;
    if (typeof row.name !== "string" || typeof row.ms !== "number") continue;
    const status = typeof row.status === "number" ? row.status : 0;
    const outcome =
      row.outcome === "ok" ||
      row.outcome === "slow" ||
      row.outcome === "error" ||
      row.outcome === "skip"
        ? row.outcome
        : classifyObsOutcome(status, row.ms);
    parts.push({
      name: row.name.slice(0, 64),
      ms: Math.max(0, Math.round(row.ms)),
      status,
      outcome,
      err: typeof row.err === "string" ? row.err.slice(0, 200) : undefined,
    });
  }
  return {
    kind: "board.poll",
    totalMs: Math.max(0, Math.round(o.totalMs)),
    parts: parts.slice(0, 40),
    source: typeof o.source === "string" ? o.source.slice(0, 64) : undefined,
  };
}
