"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_SOFT_MAX_F,
  DEFAULT_SOFT_MIN_F,
  MAX_QUIET_PERIOD_MINUTES,
  MIN_QUIET_PERIOD_MINUTES,
  OCCUPANCY_BUCKETS,
  bucketLabel,
  formatPresenceHeatNightWindow,
  formatQuietRemaining,
  intentLabel,
  presenceHeatRulesToChatAttachment,
  type OccupancyBucket,
  type PresenceHeatIntent,
  type PresenceHeatStatus,
} from "@/lib/nest-presence-heat-format";
import type { ChatAttachment } from "@/lib/tabular";

type StatusPayload = PresenceHeatStatus & { error?: string };

const APPLY_DELAY_MS = 450;
const OVERRIDE_MIN = 15;
const OVERRIDE_MAX = 180;
const OVERRIDE_STEP = 15;
/** localStorage: remember whether Heat rules editors are open (default collapsed). */
const RULES_EXPANDED_KEY = "fb.nestPresenceHeat.rulesExpanded";

function readRulesExpanded(): boolean {
  try {
    return window.localStorage.getItem(RULES_EXPANDED_KEY) === "1";
  } catch {
    return false;
  }
}

function writeRulesExpanded(expanded: boolean): void {
  try {
    window.localStorage.setItem(RULES_EXPANDED_KEY, expanded ? "1" : "0");
  } catch {
    /* ignore quota / private mode */
  }
}

/** One-line peek when the rules editors are collapsed. */
function rulesCollapsedPeek(s: PresenceHeatStatus): string {
  const night = !s.nightEnabled
    ? "Night off"
    : `Night home ${s.nightHomeTargetF}° · empty ${s.nightEmptyTargetF}°`;
  return `${night} · Quiet ${s.quietPeriodMinutes}m`;
}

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

function CompactStepper({
  label,
  value,
  unit,
  min,
  max,
  step = 1,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  unit?: string;
  min: number;
  max: number;
  step?: number;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  const btn =
    "flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-slate-700 bg-slate-800/80 text-lg leading-none text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:w-9";
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="min-w-0 flex-1 truncate text-slate-300">{label}</span>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          className={btn}
          aria-label={`${label} down`}
          disabled={disabled || value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
        >
          −
        </button>
        <span className="min-w-[3.25rem] text-center text-sm font-semibold tabular-nums text-white sm:text-base">
          {value}
          {unit ?? ""}
        </span>
        <button
          type="button"
          className={btn}
          aria-label={`${label} up`}
          disabled={disabled || value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
        >
          +
        </button>
      </div>
    </div>
  );
}

export function NestPresenceHeatStatus({
  onClipToChat,
}: {
  /** Clip current rules into the AI composer (AppShell opens Ask / AI chat). */
  onClipToChat?: (attachment: ChatAttachment) => void;
} = {}) {
  const [status, setStatus] = useState<StatusPayload | null>(null);
  const [busy, setBusy] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<PresenceHeatStatus | null>(null);
  /** Collapsed by default so the wall Indoor card stays compact; expand to edit. */
  const [rulesExpanded, setRulesExpanded] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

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
      setDraft((prev) => (prev ? prev : null));
    } catch {
      if (signal?.aborted) return;
      setStatus(null);
    }
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    // Defer setState — react-hooks/set-state-in-effect forbids sync updates here.
    const t = window.setTimeout(() => {
      setRulesExpanded(readRulesExpanded());
      void refresh(ac.signal);
    }, 0);
    const id = window.setInterval(() => void refresh(), 30_000);
    return () => {
      window.clearTimeout(t);
      ac.abort();
      window.clearInterval(id);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [refresh]);

  const toggleRulesExpanded = () => {
    setRulesExpanded((prev) => {
      const next = !prev;
      writeRulesExpanded(next);
      return next;
    });
  };

  // Keep draft in sync when not mid-edit / not busy with a queued patch.
  useEffect(() => {
    if (!status || status.error) return;
    if (editing) return;
    const t = window.setTimeout(() => setDraft(status), 0);
    return () => window.clearTimeout(t);
  }, [status, editing]);

  if (!status || status.error) return null;

  const view = draft ?? status;
  const softMin = view.softMinF ?? DEFAULT_SOFT_MIN_F;
  const softMax = view.softMaxF ?? DEFAULT_SOFT_MAX_F;
  const locked = busy || status.envKillSwitch;

  const applyPatch = async (body: Record<string, unknown>) => {
    setBusy(true);
    setSaveError(null);
    try {
      const res = await fetch("/api/nest/presence-heat", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as StatusPayload;
      if (!res.ok) {
        setSaveError(data.error || `Could not save (HTTP ${res.status})`);
        return;
      }
      setStatus(data);
      setDraft(data);
    } catch {
      setSaveError("Could not reach the board server.");
    } finally {
      setBusy(false);
    }
  };

  const queuePatch = (body: Record<string, unknown>, nextDraft: PresenceHeatStatus) => {
    setEditing(true);
    setDraft(nextDraft);
    setSaveError(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void applyPatch(body).finally(() => {
        setEditing(false);
      });
    }, APPLY_DELAY_MS);
  };

  const setBucketTarget = (bucket: OccupancyBucket, targetF: number) => {
    const next: PresenceHeatStatus = {
      ...view,
      rules: {
        ...view.rules,
        [bucket]: { mode: "HEAT", targetF },
      },
    };
    queuePatch({ rules: { [bucket]: targetF } }, next);
  };

  const setNightHome = (nightHomeTargetF: number) => {
    queuePatch({ nightHomeTargetF }, { ...view, nightHomeTargetF });
  };

  const setNightEmpty = (nightEmptyTargetF: number) => {
    queuePatch({ nightEmptyTargetF }, { ...view, nightEmptyTargetF });
  };

  const setQuiet = (quietPeriodMinutes: number) => {
    queuePatch({ quietPeriodMinutes }, { ...view, quietPeriodMinutes });
  };

  const setOverridePause = (overridePauseMinutes: number) => {
    queuePatch({ overridePauseMinutes }, { ...view, overridePauseMinutes });
  };

  const toggle = () => {
    void applyPatch({ enabled: !status.enabled });
  };

  const toggleNight = () => {
    void applyPatch({ nightEnabled: !view.nightEnabled });
  };

  const clearPause = () => {
    void applyPatch({ clearOverride: true });
  };

  const addRulesToChat = () => {
    if (!onClipToChat) return;
    onClipToChat(presenceHeatRulesToChatAttachment(status));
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
              disabled={locked}
              onClick={() => void clearPause()}
              className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            >
              Resume
            </button>
          ) : null}
          <button
            type="button"
            disabled={locked}
            onClick={() => void toggle()}
            className="rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
            data-testid="nest-presence-heat-enable"
          >
            {status.enabled ? "Turn off" : "Turn on"}
          </button>
        </div>
      </div>

      <div
        className="mt-2 border-t border-slate-800/80 pt-2 text-xs leading-snug text-slate-400 sm:text-sm"
        data-testid="nest-presence-heat-rules"
      >
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            className="flex min-w-0 flex-1 items-center gap-2 rounded-md text-left hover:bg-slate-800/40"
            onClick={toggleRulesExpanded}
            aria-expanded={rulesExpanded}
            aria-controls="nest-presence-heat-rules-body"
            data-testid="nest-presence-heat-rules-toggle"
          >
            <span className="font-medium uppercase tracking-wide text-slate-500">Heat rules</span>
            {!rulesExpanded ? (
              <span className="min-w-0 truncate font-normal normal-case tracking-normal text-slate-400">
                {rulesCollapsedPeek(status)}
              </span>
            ) : (
              <span className="text-[10px] font-normal normal-case tracking-normal text-slate-500 sm:text-xs">
                Soft {softMin}–{softMax}°F
              </span>
            )}
          </button>
          <button
            type="button"
            className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-slate-800/70 hover:text-white"
            onClick={toggleRulesExpanded}
            aria-label={rulesExpanded ? "Collapse heat rules" : "Expand heat rules"}
            title={rulesExpanded ? "Collapse heat rules" : "Expand heat rules"}
            data-testid="nest-presence-heat-rules-chevron"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-4 w-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {rulesExpanded ? (
                <path d="M6 9l6 6 6-6" />
              ) : (
                <path d="M6 15l6-6 6 6" />
              )}
            </svg>
          </button>
        </div>

        {rulesExpanded ? (
          <div
            id="nest-presence-heat-rules-body"
            className="mt-2 space-y-2"
            data-testid="nest-presence-heat-rules-body"
          >
            <div className="space-y-1.5" data-testid="nest-presence-heat-day-editor">
              <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 sm:text-xs">
                Day (Who’s home)
              </p>
              {OCCUPANCY_BUCKETS.map((bucket) => {
                const target = view.rules?.[bucket]?.targetF ?? softMin;
                return (
                  <CompactStepper
                    key={bucket}
                    label={bucketLabel(bucket)}
                    value={target}
                    unit="°"
                    min={softMin}
                    max={softMax}
                    disabled={locked}
                    onChange={(v) => setBucketTarget(bucket, v)}
                  />
                );
              })}
            </div>

            <div
              className="space-y-1.5 border-t border-slate-800/60 pt-2"
              data-testid="nest-presence-heat-night-editor"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 sm:text-xs">
                  Night {formatPresenceHeatNightWindow(view)}
                </p>
                <button
                  type="button"
                  disabled={locked}
                  onClick={() => void toggleNight()}
                  className="rounded-md border border-slate-700 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-slate-800 disabled:opacity-40 sm:text-xs"
                  data-testid="nest-presence-heat-night-toggle"
                >
                  {view.nightEnabled ? "Night on" : "Night off"}
                </button>
              </div>
              <CompactStepper
                label="Someone home"
                value={view.nightHomeTargetF}
                unit="°"
                min={softMin}
                max={softMax}
                disabled={locked || !view.nightEnabled}
                onChange={setNightHome}
              />
              <CompactStepper
                label="Empty house"
                value={view.nightEmptyTargetF}
                unit="°"
                min={softMin}
                max={softMax}
                disabled={locked || !view.nightEnabled}
                onChange={setNightEmpty}
              />
            </div>

            <div
              className="space-y-1.5 border-t border-slate-800/60 pt-2"
              data-testid="nest-presence-heat-timing-editor"
            >
              <p className="text-[10px] font-medium uppercase tracking-wide text-slate-500 sm:text-xs">
                Timing
              </p>
              <CompactStepper
                label="Quiet before apply"
                value={view.quietPeriodMinutes}
                unit="m"
                min={MIN_QUIET_PERIOD_MINUTES}
                max={MAX_QUIET_PERIOD_MINUTES}
                disabled={locked}
                onChange={setQuiet}
              />
              <CompactStepper
                label="Manual pause"
                value={view.overridePauseMinutes}
                unit="m"
                min={OVERRIDE_MIN}
                max={OVERRIDE_MAX}
                step={OVERRIDE_STEP}
                disabled={locked}
                onChange={setOverridePause}
              />
            </div>

            {status.envKillSwitch ? (
              <p className="text-amber-300/90">
                Env kill-switch is on (NEST_PRESENCE_HEAT_ENABLED=0) — board edits are locked.
              </p>
            ) : null}
            {saveError ? <p className="text-rose-300/90">{saveError}</p> : null}
            {busy ? <p className="animate-pulse text-sky-300/90">Saving…</p> : null}

            {onClipToChat ? (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={addRulesToChat}
                  className="rounded-md border border-emerald-700/60 bg-emerald-950/40 px-2.5 py-1 text-xs font-medium text-emerald-100 hover:border-emerald-500 hover:bg-emerald-900/50 sm:text-sm"
                  data-testid="nest-presence-heat-add-to-chat"
                >
                  Add to chat
                </button>
              </div>
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  );
}
