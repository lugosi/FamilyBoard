"use client";

import { WeatherIcon } from "@/components/WeatherIcon";
import {
  addDays,
  allDayEventsForCompactDay,
  dateKeyLocal,
  displayInstantForTimedOnDay,
  eventBarClass,
  eventColorDotClass,
  formatCompactTime,
  getEventBounds,
  startOfDay,
  timedEventsForCompactDay,
  type GEvent,
} from "@/lib/calendar-layout";
import type { DailyForecast } from "@/lib/weather";

type SourceEvent = GEvent & {
  sourceCalendarSummary?: string;
  sourceCalendarColor?: string | null;
};

type Props = {
  /** Local range, inclusive on both ends. */
  from: Date;
  toInclusive: Date;
  events: GEvent[];
  dailyForecastByDate?: Record<string, DailyForecast>;
  showCalendarSource?: boolean;
  comfortable?: boolean;
  /** IANA zone for timed labels (browser or Pacific). */
  timeZone?: string;
  /** Local YYYY-MM-DD for "today" in the display zone. */
  todayKey?: string;
  onSelectEvent: (ev: GEvent) => void;
  onDoubleClickDay?: (day: Date) => void;
};

export function CompactCalendarAgenda({
  from,
  toInclusive,
  events,
  dailyForecastByDate,
  showCalendarSource = false,
  comfortable = false,
  timeZone,
  todayKey: todayKeyProp,
  onSelectEvent,
  onDoubleClickDay,
}: Props) {
  const todayKey = todayKeyProp ?? dateKeyLocal(new Date());
  const days: Array<{
    day: Date;
    key: string;
    allDay: GEvent[];
    timed: GEvent[];
  }> = [];

  const last = startOfDay(toInclusive).getTime();
  for (
    let d = startOfDay(from);
    d.getTime() <= last;
    d = addDays(d, 1)
  ) {
    const allDay = allDayEventsForCompactDay(events, d, timeZone);
    const timed = timedEventsForCompactDay(events, d, timeZone);
    const key = dateKeyLocal(d);
    // Skip empty days, but always keep today so "nothing on" is visible.
    if (allDay.length === 0 && timed.length === 0 && key !== todayKey) continue;
    days.push({ day: d, key, allDay, timed });
  }

  const rootText = comfortable
    ? "text-[16px] leading-snug"
    : "text-[15px] leading-snug";

  return (
    <div
      className={`flex min-h-0 w-full min-w-0 flex-col rounded-lg border border-slate-800 bg-black text-slate-200 ${rootText}`}
    >
      {days.length === 0 ? (
        <p className="p-4 text-slate-400">No events in this range.</p>
      ) : (
        days.map(({ day, key, allDay, timed }) => {
          const today = key === todayKey;
          const weekend = day.getDay() === 0 || day.getDay() === 6;
          const forecast = dailyForecastByDate?.[key];
          return (
            <div
              key={key}
              className={`flex min-w-0 gap-4 border-b border-slate-800 px-3 py-2.5 last:border-b-0 ${
                today ? "bg-slate-900/50" : weekend ? "bg-slate-900/25" : ""
              } ${onDoubleClickDay ? "cursor-cell" : ""}`}
              onDoubleClick={onDoubleClickDay ? () => onDoubleClickDay(day) : undefined}
            >
              <div className="flex w-28 shrink-0 items-start gap-2">
                <div className="flex flex-col leading-tight">
                  <span
                    className={`text-sm font-medium uppercase tracking-wide ${
                      today ? "text-sky-300" : "text-slate-500"
                    }`}
                  >
                    {day.toLocaleDateString(undefined, { weekday: "short" })}
                  </span>
                  <span
                    className={`mt-0.5 inline-flex w-fit items-center rounded-full px-2 py-0.5 text-lg font-semibold tabular-nums ${
                      today ? "bg-blue-600 text-white" : "text-slate-200"
                    }`}
                  >
                    {day.toLocaleDateString(undefined, {
                      month: "short",
                      day: "numeric",
                    })}
                  </span>
                </div>
                {forecast ? (
                  <div
                    className="flex flex-col items-center leading-none"
                    title={`High ${Math.round(forecast.maxF)}° / low ${Math.round(forecast.minF)}°`}
                  >
                    <WeatherIcon
                      code={forecast.code}
                      className="h-7 w-7 shrink-0 text-sky-300"
                    />
                    <span className="mt-0.5 whitespace-nowrap text-[11px] tabular-nums">
                      <span className="font-medium text-slate-200">
                        {Math.round(forecast.maxF)}°
                      </span>
                      <span className="text-slate-500">/</span>
                      <span className="text-slate-400">{Math.round(forecast.minF)}°</span>
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {allDay.length === 0 && timed.length === 0 ? (
                  <span className="py-1 text-slate-500">No events</span>
                ) : null}
                {allDay.map((ev) => (
                  <button
                    key={`${key}-all-${ev.id ?? ev.summary ?? "untitled"}`}
                    type="button"
                    onClick={() => onSelectEvent(ev)}
                    onDoubleClick={(e) => e.stopPropagation()}
                    className={`flex min-w-0 items-center gap-2 rounded px-2 py-1 text-left font-medium hover:brightness-110 ${eventBarClass(ev.summary)}`}
                    style={
                      showCalendarSource ? sourceCalendarBarStyle(ev as SourceEvent) : undefined
                    }
                    title={ev.summary ?? ""}
                  >
                    <span className="w-24 shrink-0 text-sm font-bold uppercase tracking-wide opacity-90">
                      All day
                    </span>
                    <span className="truncate">
                      {showCalendarSource ? `${shortCalendarLabel(ev as SourceEvent)} ` : ""}
                      {ev.summary || "(No title)"}
                    </span>
                  </button>
                ))}
                {timed.map((ev) => {
                  const start = displayInstantForTimedOnDay(ev, day, timeZone);
                  const bounds = getEventBounds(ev);
                  const end =
                    bounds && bounds.kind === "timed" ? bounds.end : null;
                  return (
                    <button
                      key={`${key}-${ev.id ?? ev.start?.dateTime}`}
                      type="button"
                      onClick={() => onSelectEvent(ev)}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="flex min-w-0 items-center gap-2 rounded px-2 py-1 text-left hover:bg-white/5"
                      title={ev.summary ?? ""}
                    >
                      <span
                        className={`h-2.5 w-2.5 shrink-0 rounded-full ${
                          showCalendarSource ? "" : eventColorDotClass(ev.summary)
                        }`}
                        style={
                          showCalendarSource
                            ? sourceCalendarDotStyle(ev as SourceEvent)
                            : undefined
                        }
                      />
                      <span className="w-24 shrink-0 tabular-nums text-slate-400">
                        {formatCompactTime(start, timeZone)}
                        {end ? `–${formatCompactTime(end, timeZone)}` : ""}
                      </span>
                      <span className="min-w-0 truncate text-slate-100">
                        {showCalendarSource ? (
                          <span className="text-slate-400">
                            {shortCalendarLabel(ev as SourceEvent)}{" "}
                          </span>
                        ) : null}
                        {ev.summary || "(No title)"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })
      )}
    </div>
  );
}

function shortCalendarLabel(ev: SourceEvent): string {
  const s = ev.sourceCalendarSummary?.trim();
  if (!s) return "";
  if (s.length <= 12) return `[${s}]`;
  return `[${s.slice(0, 11)}…]`;
}

function sourceCalendarDotStyle(ev: SourceEvent): { backgroundColor: string } {
  return { backgroundColor: ev.sourceCalendarColor ?? "#6b7280" };
}

function sourceCalendarBarStyle(ev: SourceEvent): {
  backgroundColor?: string;
  borderColor?: string;
} {
  if (!ev.sourceCalendarColor) return {};
  return {
    backgroundColor: ev.sourceCalendarColor,
    borderColor: ev.sourceCalendarColor,
  };
}
