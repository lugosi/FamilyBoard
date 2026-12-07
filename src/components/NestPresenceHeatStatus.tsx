"use client";

import { useCallback, useEffect, useState } from "react";
import {
  formatQuietRemaining,
  intentLabel,
  type PresenceHeatIntent,
  type PresenceHeatStatus,
} from "@/lib/nest-presence-heat-format";

type StatusPayload = PresenceHeatStatus & { error?: string };

function summarize(s: PresenceHeatStatus): string {
  const sourceLabel = intentLabel(s.desiredSource as PresenceHeatIntent);
  const source = `${s.desiredTargetF}°F (${sourceLabel})`;
  if (s.envKillSwitch) return `Presence heat off (env) · ${sourceLabel}`;
  if (!s.enabled) return `Presence heat off · would target ${source}`;
  if (s.overrideActive) {
    return `Presence heat paused (manual) · ${sourceLabel}`;
  }
  if (s.quietRemainingMs > 0) {
    return `Presence heat → ${source} in ${formatQuietRemaining(s.quietRemainingMs)}`;
  }
  if (s.lastAppliedTargetF != null && s.lastAppliedIntent === s.desiredSource) {
    return `Presence heat · ${s.lastAppliedTargetF}°F (${sourceLabel})`;
  }
  if (s.lastSkipReason === "eco_mode") {
    return `Presence heat skipped · Nest Eco (${sourceLabel})`;
  }
  if (s.lastSkipReason === "offline") {
    return `Presence heat skipped · Nest offline (${sourceLabel})`;
  }
  return `Presence heat · ${source}`;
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
    } catch {
      if (signal?.aborted) return;
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    // Defer setState — react-hooks/set-state-in-effect forbids sync updates here.
    const t = window.setTimeout(() => {
      void refresh(ac.signal);
    }, 0);
    const id = window.setInterval(() => void refresh(), 30_000);
    return () => {
      window.clearTimeout(t);
      ac.abort();
      window.clearInterval(id);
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
