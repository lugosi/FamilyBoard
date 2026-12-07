/** Browser helpers for board poll timing → server `[fb-obs]` logs. */

import {
  DEFAULT_OBS_SLOW_MS,
  classifyObsOutcome,
  formatObsLine,
  type BoardObsPayload,
  type ObsPart,
} from "./obs-format";

export type { BoardObsPayload, ObsPart };

export async function timedFetch(
  name: string,
  input: RequestInfo | URL,
  init?: RequestInit,
  slowMs: number = DEFAULT_OBS_SLOW_MS,
): Promise<{ res: Response; part: ObsPart }> {
  const t0 = performance.now();
  const res = await fetch(input, init);
  const ms = Math.round(performance.now() - t0);
  return {
    res,
    part: {
      name,
      ms,
      status: res.status,
      outcome: classifyObsOutcome(res.status, ms, slowMs),
    },
  };
}

/** Fire-and-forget: POST poll summary so TrueNAS Docker logs see wall timings. */
export function reportBoardObs(payload: BoardObsPayload): void {
  try {
    // DevTools: filtered under Verbose / debug unless opened.
    console.debug(formatObsLine(payload));
  } catch {
    /* ignore */
  }
  try {
    void fetch("/api/obs/board", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* ignore */
  }
}
