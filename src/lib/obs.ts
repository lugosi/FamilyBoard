import { NextResponse } from "next/server";
import {
  DEFAULT_OBS_SLOW_MS,
  classifyObsOutcome,
  formatObsLine,
  shouldLogObsEvent,
  type BoardObsPayload,
  type ObsOutcome,
} from "./obs-format";
import {
  formatUxLine,
  shouldLogUx,
  type UxEvent,
} from "./ux-format";

function obsMode(): string {
  return process.env.BOARD_OBS ?? "1";
}

function uxMode(): string {
  return process.env.BOARD_UX ?? process.env.BOARD_OBS ?? "1";
}

export function obsSlowMs(): number {
  const raw = process.env.BOARD_OBS_SLOW_MS;
  if (!raw) return DEFAULT_OBS_SLOW_MS;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : DEFAULT_OBS_SLOW_MS;
}

export function logObsEvent(
  event:
    | BoardObsPayload
    | {
        kind: "api";
        route: string;
        ms: number;
        status: number;
        outcome: ObsOutcome;
        err?: string;
      },
): void {
  const slowMs = obsSlowMs();
  const outcome =
    event.kind === "api"
      ? event.outcome
      : event.parts.some((p) => p.outcome === "error")
        ? "error"
        : event.parts.some((p) => p.outcome === "slow") || event.totalMs >= slowMs
          ? "slow"
          : "ok";
  if (!shouldLogObsEvent(outcome, obsMode())) return;
  // Structured one-liner for TrueNAS / Docker: `grep '\[fb-obs\]'`.
  console.log(formatObsLine(event, slowMs));
}

function stampServerTiming(res: Response, route: string, ms: number, outcome: ObsOutcome): void {
  try {
    // Safe to set on NextResponse; ignore if immutable.
    res.headers.set(
      "Server-Timing",
      `fb;desc="${route.replace(/[^a-zA-Z0-9._-]/g, "_")}";dur=${ms}`,
    );
    res.headers.set("X-Fb-Obs", `${route};dur=${ms};outcome=${outcome}`);
  } catch {
    /* headers may be locked */
  }
}

/**
 * Time a route handler, log `[fb-obs]`, and stamp Server-Timing / X-Fb-Obs.
 * Low overhead: one Date + one console.log when enabled.
 */
export async function withRouteObs(
  route: string,
  run: () => Promise<Response>,
): Promise<Response> {
  const mode = obsMode().trim().toLowerCase();
  if (mode === "0" || mode === "off" || mode === "false") {
    return run();
  }
  const t0 = performance.now();
  try {
    const res = await run();
    const ms = Math.round(performance.now() - t0);
    const outcome = classifyObsOutcome(res.status, ms, obsSlowMs());
    stampServerTiming(res, route, ms, outcome);
    logObsEvent({
      kind: "api",
      route,
      ms,
      status: res.status,
      outcome,
    });
    return res;
  } catch (e) {
    const ms = Math.round(performance.now() - t0);
    const err = e instanceof Error ? e.message : "error";
    logObsEvent({
      kind: "api",
      route,
      ms,
      status: 0,
      outcome: "error",
      err,
    });
    throw e;
  }
}

/** Accept a client board-poll summary and log it (same greppable line). */
export function ingestBoardObs(payload: BoardObsPayload): void {
  logObsEvent(payload);
}

/** Log a privacy-scrubbed UX event (`[fb-ux]`). */
export function logUxEvent(event: UxEvent): void {
  if (!shouldLogUx(uxMode())) return;
  console.log(formatUxLine(event));
}

export function ingestUxEvent(event: UxEvent): void {
  logUxEvent(event);
}

/** Tiny JSON ack used by POST /api/obs/board and /api/obs/ux. */
export function obsAck(): NextResponse {
  return NextResponse.json({ ok: true });
}
