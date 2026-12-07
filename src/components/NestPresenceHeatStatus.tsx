"use client";

import { useCallback, useEffect, useState } from "react";
import {
  bucketLabel,
  formatQuietRemaining,
  type OccupancyBucket,
  type PresenceHeatStatus,
} from "@/lib/nest-presence-heat-format";

type StatusPayload = PresenceHeatStatus & { error?: string };

function summarize(s: PresenceHeatStatus): string {
  const bucket = bucketLabel(s.bucket as OccupancyBucket);
  if (s.envKillSwitch) return `Presence heat off (env) · ${bucket}`;
  if (!s.enabled) return `Presence heat off · would target ${s.desiredTargetF}°F (${bucket})`;
  if (s.overrideActive) {
    return `Presence heat paused (manual) · ${bucket}`;
  }
  if (s.quietRemainingMs > 0) {
    return `Presence heat → ${s.desiredTargetF}°F in ${formatQuietRemaining(s.quietRemainingMs)} (${bucket})`;
  }
  if (s.lastAppliedTargetF != null && s.lastAppliedBucket === s.bucket) {
    return `Presence heat · ${s.lastAppliedTargetF}°F (${bucket})`;
  }
  if (s.lastSkipReason === "eco_mode") return `Presence heat skipped · Nest Eco (${bucket})`;
  if (s.lastSkipReason === "offline") return `Presence heat skipped · Nest offline (${bucket})`;
  return `Presence heat · ${bucket} → ${s.desiredTargetF}°F`;
}

export function NestPresenceHeatStatus() {
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/nest/presence-heat", { cache: "no-store", signal });
      const data = (await res.json().catch(() => ({}))) as StatusPayload;
      if (!res.ok) {
        setStatus({
          ...(data as PresenceHeatStatus),
          error: data.error || `HTTP ${res.status}`,
        } as StatusPayload);
        return;
      }
      setStatus(data);
    } catch (e) {
      if (signal?.aborted) return;
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    void refresh(ac.signal);
    const id = setInterval(() => void refresh(), 30_000);
    return () => {
      ac.abort();
      clearInterval(id);
    };
  }, [refresh]);

  if (!status || status.error) return null;

  const toggle = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/nest/presence-heat", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !status.enabled }),
      });
      const data = (await res.json().catch(() => ({}))) as StatusPayload;
      if (res.ok) setStatus(data);
    } finally {
      setBusy(false);
    }
  };

  const clearPause = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/nest/presence-heat", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clearOverride: true }),
      });
      const data = (await res.json().catch(() => ({}))) as StatusPayload;
      if (res.ok) setStatus(data);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2 text-sm text-slate-300 sm:text-base"
      data-testid="nest-presence-heat-status"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="min-w-0 flex-1 leading-snug">{summarize(status)}</p>
        <div className="flex shrink-0 gap-2">
          {status.overrideActive ? (
            <button
              type="button"
              disabled={busy || status.envKillSwitch}
              onClick={() => void clearPause()}
              className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              Resume
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy || status.envKillSwitch}
            onClick={() => void toggle()}
            className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
          >
            {status.enabled ? "Turn off" : "Turn on"}
          </button>
        </div>
      </div>
    </div>
  );
}
