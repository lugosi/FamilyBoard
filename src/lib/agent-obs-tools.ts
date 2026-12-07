import type { AgentTool } from "./agent";
import { listObsBuffer } from "./obs-buffer";
import type { ObsExportChannel } from "./obs-export";

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;

/**
 * Always-on tool so board/Slack chat (and Cursor↔FamilyBoard) can pull recent
 * timing + UX events without SSH docker log scrape. Export is privacy-scrubbed.
 */
export function buildObsTools(): AgentTool[] {
  return [
    {
      declaration: {
        name: "board_observability_logs",
        description:
          "Fetch recent FamilyBoard observability events from the in-process ring buffer: API/board-poll timings ([fb-obs]) and behavior ([fb-ux]). Use when diagnosing slow widgets, failed polls, or household UX patterns (tabs, chat sends, widget actions). Returns privacy-scrubbed rows only: role + platform + hashed actor ids — never emails, names, chat text, or tokens. Optional limit (default 40, max 200), channel (all|obs|ux), and outcome filter for timings (ok|slow|error).",
        parameters: {
          type: "object",
          properties: {
            limit: {
              type: "number",
              description: "How many newest matching events to return (1–200, default 40).",
            },
            channel: {
              type: "string",
              description: 'Filter: "all" (default), "obs" (timings), or "ux" (behavior).',
            },
            outcome: {
              type: "string",
              description:
                'Optional obs filter: "ok", "slow", or "error" (board.poll uses slow/failed flags).',
            },
          },
        },
      },
      async run(args) {
        const channelRaw = (str(args.channel) ?? "all").toLowerCase();
        const channel: ObsExportChannel | "all" =
          channelRaw === "obs" || channelRaw === "ux" ? channelRaw : "all";
        const outcomeRaw = str(args.outcome)?.toLowerCase();
        const outcome =
          outcomeRaw === "ok" ||
          outcomeRaw === "slow" ||
          outcomeRaw === "error" ||
          outcomeRaw === "skip"
            ? outcomeRaw
            : undefined;
        const limit =
          typeof args.limit === "number"
            ? args.limit
            : typeof args.limit === "string"
              ? Number(args.limit)
              : 40;

        const { events, total, capacity } = await listObsBuffer({
          limit,
          channel,
          outcome,
        });

        const slowOrFail = events.filter(
          (e) =>
            e.channel === "obs" &&
            ((e.kind === "api" && (e.outcome === "slow" || e.outcome === "error")) ||
              (e.kind === "board.poll" && (e.slow || e.failed))),
        ).length;

        return {
          response: {
            scrubbed: true,
            note:
              "Actors are role + actorHash only (no emails/names). Stdout Docker lines may still include allowlist email for SSH grep.",
            capacity,
            total,
            count: events.length,
            channel,
            outcome: outcome ?? null,
            slowOrFailInPage: slowOrFail,
            events,
          },
          label: `Obs logs (${events.length}${channel === "all" ? "" : ` ${channel}`})`,
        };
      },
    },
  ];
}
