"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ThermostatMode, ThermostatState } from "@/lib/nest-thermostat";

const MODE_LABEL: Record<ThermostatMode, string> = {
  HEAT: "Heat",
  COOL: "Cool",
  HEATCOOL: "Auto",
  OFF: "Off",
};
const MODE_API: Record<ThermostatMode, string> = {
  HEAT: "heat",
  COOL: "cool",
  HEATCOOL: "heat-cool",
  OFF: "off",
};
const MODE_ORDER: ThermostatMode[] = ["HEAT", "COOL", "HEATCOOL", "OFF"];
const APPLY_DELAY_MS = 800;
const MIN_GAP = 3;

type Draft = { targetF?: number; heatF?: number; coolF?: number };

function Stepper({
  label,
  value,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  const btn =
    "flex h-11 w-11 items-center justify-center rounded-full border border-slate-700 bg-slate-800/80 text-2xl leading-none text-white hover:bg-slate-700 disabled:cursor-not-allowed disabled:opacity-40 sm:h-12 sm:w-12";
  return (
    <div className="flex items-center gap-3">
      <button
        type="button"
        className={btn}
        aria-label={`${label} down`}
        disabled={disabled || value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <div className="min-w-[4.5rem] text-center">
        <div className="text-3xl font-semibold tabular-nums text-white sm:text-4xl">{value}°</div>
        <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      </div>
      <button
        type="button"
        className={btn}
        aria-label={`${label} up`}
        disabled={disabled || value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}

function ThermostatRow({
  thermostat,
  showLabel,
  onUpdate,
}: {
  thermostat: ThermostatState;
  showLabel: boolean;
  onUpdate: (t: ThermostatState) => void;
}) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      setPending(true);
      setError(null);
      try {
        const res = await fetch("/api/nest/thermostat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ deviceId: thermostat.id, ...body }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          error?: string;
          thermostat?: ThermostatState;
        };
        if (!res.ok || !data.thermostat) {
          setError(data.error || "Could not change the thermostat.");
        } else {
          onUpdate(data.thermostat);
        }
      } catch {
        setError("Could not reach the board server.");
      } finally {
        setDraft(null);
        setPending(false);
      }
    },
    [onUpdate, thermostat.id],
  );

  const mode = thermostat.mode;
  const locked = thermostat.eco || !thermostat.online;
  const busy = pending || locked;
  const min = thermostat.minF;
  const max = thermostat.maxF;

  const queueApply = (next: Draft) => {
    setDraft(next);
    setError(null);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      void send(next);
    }, APPLY_DELAY_MS);
  };

  const shownTarget = draft?.targetF ?? thermostat.targetF;
  const shownHeat = draft?.heatF ?? thermostat.heatF;
  const shownCool = draft?.coolF ?? thermostat.coolF;

  const modes = MODE_ORDER.filter((m) => thermostat.availableModes.includes(m));

  const status = !thermostat.online
    ? "Offline"
    : thermostat.eco
      ? "Eco"
      : thermostat.hvacStatus === "HEATING"
        ? "Heating"
        : thermostat.hvacStatus === "COOLING"
          ? "Cooling"
          : null;

  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3">
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0 truncate text-sm font-medium text-slate-200 sm:text-base">
          {showLabel ? thermostat.label : "Thermostat"}
          {thermostat.ambientF !== null ? (
            <span className="ml-2 font-normal text-slate-400">
              now {Math.round(thermostat.ambientF)}°F
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2 text-xs">
          {pending ? <span className="animate-pulse text-sky-300">Applying…</span> : null}
          {status ? (
            <span
              className={`rounded-full px-2 py-0.5 ${
                status === "Heating"
                  ? "bg-orange-500/20 text-orange-300"
                  : status === "Cooling"
                    ? "bg-sky-500/20 text-sky-300"
                    : "bg-slate-700/60 text-slate-300"
              }`}
            >
              {status}
            </span>
          ) : null}
        </div>
      </div>

      {modes.length > 0 ? (
        <div className="mt-3 grid grid-cols-4 gap-1.5" role="group" aria-label="Thermostat mode">
          {modes.map((m) => (
            <button
              key={m}
              type="button"
              disabled={busy}
              aria-pressed={mode === m}
              onClick={() => {
                if (m === mode) return;
                if (timer.current) clearTimeout(timer.current);
                setDraft(null);
                void send({ mode: MODE_API[m] });
              }}
              className={`rounded-lg px-2 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50 sm:text-base ${
                mode === m
                  ? "bg-white text-slate-900"
                  : "bg-slate-800/80 text-slate-200 hover:bg-slate-700"
              }`}
            >
              {MODE_LABEL[m]}
            </button>
          ))}
        </div>
      ) : null}

      {mode === "HEAT" || mode === "COOL" ? (
        shownTarget !== null ? (
          <div className="mt-3 flex justify-center">
            <Stepper
              label={mode === "HEAT" ? "Heat to" : "Cool to"}
              value={shownTarget}
              min={min}
              max={max}
              disabled={busy}
              onChange={(v) => queueApply({ targetF: v })}
            />
          </div>
        ) : null
      ) : null}

      {mode === "HEATCOOL" && shownHeat !== null && shownCool !== null ? (
        <div className="mt-3 flex flex-wrap justify-center gap-x-6 gap-y-3">
          <Stepper
            label="Heat"
            value={shownHeat}
            min={min}
            max={shownCool - MIN_GAP}
            disabled={busy}
            onChange={(v) => queueApply({ heatF: v, coolF: shownCool })}
          />
          <Stepper
            label="Cool"
            value={shownCool}
            min={shownHeat + MIN_GAP}
            max={max}
            disabled={busy}
            onChange={(v) => queueApply({ heatF: shownHeat, coolF: v })}
          />
        </div>
      ) : null}

      {mode === "OFF" ? (
        <p className="mt-3 text-center text-sm text-slate-400">Off — pick Heat, Cool, or Auto.</p>
      ) : null}
      {thermostat.eco ? (
        <p className="mt-3 text-center text-sm text-emerald-300/90">
          Eco mode is on. Turn it off at the thermostat or in the Home app to change settings.
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-3 rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200"
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function NestThermostatControls({
  thermostats,
  onUpdate,
}: {
  thermostats: ThermostatState[];
  onUpdate: (t: ThermostatState) => void;
}) {
  if (thermostats.length === 0) return null;
  return (
    <div className="space-y-2" data-testid="nest-thermostat-controls">
      {thermostats.map((t) => (
        <ThermostatRow
          key={t.id}
          thermostat={t}
          showLabel={thermostats.length > 1}
          onUpdate={onUpdate}
        />
      ))}
    </div>
  );
}
