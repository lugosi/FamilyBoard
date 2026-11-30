"use client";

import {
  WEEKDAYS,
  describeRecurrence,
  normalizeRecurrence,
  weekdayCodeFromDateKey,
  type WeekdayCode,
} from "@/lib/calendar-recurrence";

const INPUT =
  "w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white outline-none focus:border-sky-500 sm:text-lg";

const DAY_SHORT: Record<WeekdayCode, string> = {
  MO: "Mon",
  TU: "Tue",
  WE: "Wed",
  TH: "Thu",
  FR: "Fri",
  SA: "Sat",
  SU: "Sun",
};

export type BoardRepeat = "none" | "daily" | "weekly" | "weekdays" | "monthly" | "yearly";

type Props = {
  startValue: string;
  repeat: BoardRepeat;
  interval: number;
  byDay: WeekdayCode[];
  until: string;
  onRepeat: (repeat: BoardRepeat) => void;
  onInterval: (interval: number) => void;
  onByDay: (days: WeekdayCode[]) => void;
  onUntil: (until: string) => void;
};

function startDateKey(value: string): string {
  const key = value.trim().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(key) ? key : "";
}

function unit(repeat: BoardRepeat): string {
  if (repeat === "daily") return "days";
  if (repeat === "monthly") return "months";
  if (repeat === "yearly") return "years";
  return "weeks";
}

export function EventRepeatFields({
  startValue,
  repeat,
  interval,
  byDay,
  until,
  onRepeat,
  onInterval,
  onByDay,
  onUntil,
}: Props) {
  const dateKey = startDateKey(startValue);
  let phrase = "";
  let error = "";
  if (repeat !== "none" && dateKey) {
    try {
      const normalized = normalizeRecurrence(
        {
          repeat,
          interval,
          byDay: repeat === "weekly" ? byDay : undefined,
          until: until || undefined,
        },
        dateKey,
      );
      if (normalized) phrase = describeRecurrence(normalized);
    } catch (e) {
      error = e instanceof Error ? e.message : "Check the repeat settings";
    }
  }

  function chooseRepeat(next: BoardRepeat) {
    onRepeat(next);
    if (next === "weekly" && byDay.length === 0 && dateKey) {
      const day = weekdayCodeFromDateKey(dateKey);
      if (day) onByDay([day]);
    }
  }

  function toggleDay(code: WeekdayCode) {
    if (byDay.includes(code)) {
      if (byDay.length === 1) return;
      onByDay(byDay.filter((day) => day !== code));
      return;
    }
    onByDay(WEEKDAYS.filter((day) => byDay.includes(day) || day === code));
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-xs font-medium uppercase tracking-wide text-slate-500">
        Repeat
      </legend>
      <select
        className={INPUT}
        value={repeat}
        onChange={(e) => chooseRepeat(e.target.value as BoardRepeat)}
      >
        <option value="none">Does not repeat</option>
        <option value="daily">Daily</option>
        <option value="weekly">Weekly</option>
        <option value="weekdays">Weekdays</option>
        <option value="monthly">Monthly</option>
        <option value="yearly">Yearly</option>
      </select>
      {repeat !== "none" ? (
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-500">
          Every
          <span className="mt-1 flex items-center gap-2 normal-case tracking-normal">
            <input
              type="number"
              min={1}
              max={52}
              inputMode="numeric"
              className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white outline-none focus:border-sky-500 sm:text-lg"
              value={interval}
              onChange={(e) => {
                const n = Number(e.target.value);
                onInterval(Number.isInteger(n) && n >= 1 && n <= 52 ? n : 1);
              }}
            />
            <span className="text-base text-slate-300 sm:text-lg">{unit(repeat)}</span>
          </span>
        </label>
      ) : null}
      {repeat === "weekly" ? (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Days">
          {WEEKDAYS.map((code) => {
            const on = byDay.includes(code);
            return (
              <button
                key={code}
                type="button"
                aria-pressed={on}
                className={
                  on
                    ? "rounded-md border border-sky-500 bg-sky-600 px-2.5 py-1.5 text-sm font-medium text-white"
                    : "rounded-md border border-slate-700 px-2.5 py-1.5 text-sm text-slate-300 hover:bg-slate-800"
                }
                onClick={() => toggleDay(code)}
              >
                {DAY_SHORT[code]}
              </button>
            );
          })}
        </div>
      ) : null}
      {repeat !== "none" ? (
        <label className="block text-xs font-medium uppercase tracking-wide text-slate-500">
          Until
          <input
            type="date"
            className={`${INPUT} mt-1`}
            value={until}
            min={dateKey || undefined}
            onChange={(e) => onUntil(e.target.value)}
          />
        </label>
      ) : null}
      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
      {phrase && !error ? (
        <p className="text-sm text-slate-400">
          {phrase.charAt(0).toUpperCase()}
          {phrase.slice(1)}.
        </p>
      ) : null}
    </fieldset>
  );
}
