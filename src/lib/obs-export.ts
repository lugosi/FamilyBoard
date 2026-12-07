/**
 * Privacy scrubber for shared / exported observability events.
 *
 * Stdout `[fb-obs]` / `[fb-ux]` lines may still carry allowlist email + Google
 * sub for TrueNAS/Docker ops. The board-facing export path (GET /api/obs/recent
 * + agent tool) must never return raw emails, names, chat text, or tokens —
 * only role + platform and a short stable actorHash.
 */

import type { ObsEvent } from "./obs-format";
import { boardPollFlags, DEFAULT_OBS_SLOW_MS } from "./obs-format";
import type { UxEvent, UxPlatform, UxProps } from "./ux-format";
import {
  scrubObsText,
  scrubPropsForExport,
  scrubUxActorForExport,
  type ScrubbedUxActor,
} from "./obs-export-format";

export type ObsExportChannel = "obs" | "ux";

export type {
  ScrubbedUxActor,
} from "./obs-export-format";

export {
  exportContainsRawEmail,
  hashUxActorId,
  scrubObsText,
  scrubPropsForExport,
  scrubUxActorForExport,
} from "./obs-export-format";

export type ScrubbedObsApiEvent = {
  channel: "obs";
  ts: string;
  kind: "api";
  route: string;
  ms: number;
  status: number;
  outcome: string;
  slowMs: number;
  err: string | null;
};

export type ScrubbedObsBoardEvent = {
  channel: "obs";
  ts: string;
  kind: "board.poll";
  totalMs: number;
  slowMs: number;
  slow: boolean;
  failed: boolean;
  slowNames: string[];
  failedNames: string[];
  source: string | null;
  parts: Array<{
    name: string;
    ms: number;
    status: number;
    outcome: string;
    err: string | null;
  }>;
};

export type ScrubbedUxEvent = {
  channel: "ux";
  ts: string;
  kind: "ux";
  name: string;
  actor: ScrubbedUxActor;
  platform: UxPlatform;
  props: UxProps | null;
};

export type ScrubbedObsEvent =
  | ScrubbedObsApiEvent
  | ScrubbedObsBoardEvent
  | ScrubbedUxEvent;

export function scrubObsEventForExport(
  event: ObsEvent,
  opts?: { ts?: string; slowMs?: number },
): ScrubbedObsApiEvent | ScrubbedObsBoardEvent {
  const ts = opts?.ts ?? new Date().toISOString();
  const slowMs = opts?.slowMs ?? DEFAULT_OBS_SLOW_MS;
  if (event.kind === "board.poll") {
    const flags = boardPollFlags(event.parts);
    return {
      channel: "obs",
      ts,
      kind: "board.poll",
      totalMs: event.totalMs,
      slowMs,
      slow: flags.slow,
      failed: flags.failed,
      slowNames: flags.slowNames,
      failedNames: flags.failedNames,
      source: event.source ? scrubObsText(event.source, 64) : null,
      parts: event.parts.map((p) => ({
        name: p.name,
        ms: p.ms,
        status: p.status,
        outcome: p.outcome,
        err: scrubObsText(p.err),
      })),
    };
  }
  return {
    channel: "obs",
    ts,
    kind: "api",
    route: event.route,
    ms: event.ms,
    status: event.status,
    outcome: event.outcome,
    slowMs,
    err: scrubObsText(event.err),
  };
}

export function scrubUxEventForExport(
  event: UxEvent,
  opts?: { ts?: string },
): ScrubbedUxEvent {
  return {
    channel: "ux",
    ts: opts?.ts ?? new Date().toISOString(),
    kind: "ux",
    name: event.name,
    actor: scrubUxActorForExport(event.actor),
    platform: event.platform,
    props: scrubPropsForExport(event.props) as UxProps | null,
  };
}
