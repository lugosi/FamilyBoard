"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { WeatherIcon } from "@/components/WeatherIcon";
import { useScrollClickGuard } from "@/components/useScrollClickGuard";
import type { EventDayWeather } from "@/components/calendar/CompactCalendarGrid";
import {
  addDays,
  allDayEventsForCompactDay,
  dateKeyLocal,
  displayInstantForTimedOnDay,
  eventBarClass,
  eventColorDotClass,
  formatCompactTime,
  timedEventsForCompactDay,
  type GEvent,
} from "@/lib/calendar-layout";
import { dateKeyInTimeZone } from "@/lib/display-timezone";
import type { DailyForecast } from "@/lib/weather";

type SourceEvent = GEvent & {
  sourceCalendarSummary?: string;
  sourceCalendarColor?: string | null;
};

type Props = {
  weekStarts: Date[];
  events: GEvent[];
  dailyForecastByDate?: Record<string, DailyForecast>;
  eventDayWeather?: (ev: GEvent, dateKey: string) => EventDayWeather | null;
  showCalendarSource?: boolean;
  canCreateEvent?: boolean;
  /** IANA zone for today + timed labels (browser or Pacific). */
  timeZone?: string;
  /** When set, select this day (e.g. after tapping 3-week grid overflow). */
  focusDayKey?: string | null;
  onSelectEvent: (ev: GEvent) => void;
  onCreateOnDay?: (day: Date) => void;
};

type DayBucket = {
  date: Date;
  key: string;
  allDay: GEvent[];
  timed: GEvent[];
  total: number;
};

const WEEKDAY_SHORT = new Intl.DateTimeFormat(undefined, { weekday: "short" });
const DAY_HEADER_FMT = new Intl.DateTimeFormat(undefined, {
  weekday: "short",
  month: "short",
  day: "numeric",
});

function formatEventTimeRange(ev: GEvent, day: Date, timeZone?: string): string {
  const start = displayInstantForTimedOnDay(ev, day, timeZone);
  if (!start) return "";
  const startLabel = formatCompactTime(start, timeZone);
  if (!ev.end?.dateTime) return startLabel;
  const end = new Date(ev.end.dateTime);
  if (Number.isNaN(end.getTime())) return startLabel;
  const endKey = timeZone ? dateKeyInTimeZone(end, timeZone) : dateKeyLocal(end);
  const dayKey = timeZone ? dateKeyInTimeZone(day, timeZone) : dateKeyLocal(day);
  if (endKey !== dayKey) {
    return `${startLabel} →`;
  }
  return `${startLabel} – ${formatCompactTime(end, timeZone)}`;
}

export function MobileCalendarAgenda({
  weekStarts,
  events,
  dailyForecastByDate,
  eventDayWeather,
  showCalendarSource = false,
  canCreateEvent = false,
  timeZone,
  focusDayKey,
  onSelectEvent,
  onCreateOnDay,
}: Props) {
  const todayKey = timeZone
    ? dateKeyInTimeZone(new Date(), timeZone)
    : dateKeyLocal(new Date());
  const tomorrowKey = timeZone
    ? dateKeyInTimeZone(addDays(new Date(), 1), timeZone)
    : dateKeyLocal(addDays(new Date(), 1));
  const agendaScrollRef = useRef<HTMLDivElement>(null);
  useScrollClickGuard(agendaScrollRef);

  const days = useMemo<DayBucket[]>(() => {
    const out: DayBucket[] = [];
    const seen = new Set<string>();
    for (const ws of weekStarts) {
      for (let i = 0; i < 7; i += 1) {
        const date = addDays(ws, i);
        const key = dateKeyLocal(date);
        if (seen.has(key)) continue;
        seen.add(key);
        const allDay = allDayEventsForCompactDay(events, date, timeZone);
        const timed = timedEventsForCompactDay(events, date, timeZone);
        out.push({
          date,
          key,
          allDay,
          timed,
          total: allDay.length + timed.length,
        });
      }
    }
    return out;
  }, [weekStarts, events, timeZone]);

  const defaultSelectedKey = useMemo(() => {
    if (days.some((d) => d.key === todayKey)) return todayKey;
    return days[0]?.key ?? todayKey;
  }, [days, todayKey]);

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const focusedKey =
    focusDayKey && days.some((d) => d.key === focusDayKey) ? focusDayKey : null;
  const activeKey =
    selectedKey && days.some((d) => d.key === selectedKey)
      ? selectedKey
      : (focusedKey ?? defaultSelectedKey);

  const stripItemRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const agendaSectionRefs = useRef<Map<string, HTMLElement>>(new Map());
  const stripScrollKey = focusedKey ?? defaultSelectedKey;

  // Scroll today (or overflow-focused day) into view in the horizontal strip once range changes.
  useEffect(() => {
    const btn = stripItemRefs.current.get(stripScrollKey);
    if (btn) {
      btn.scrollIntoView({ inline: "center", block: "nearest", behavior: "auto" });
    }
  }, [stripScrollKey]);

  useEffect(() => {
    if (!focusedKey) return;
    window.requestAnimationFrame(() => {
      const section = agendaSectionRefs.current.get(focusedKey);
      if (section) {
        section.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }, [focusedKey]);

  const visibleDays = useMemo(() => {
    const activeIdx = days.findIndex((d) => d.key === activeKey);
    const startIdx = activeIdx >= 0 ? activeIdx : 0;
    const fromActive = days.slice(startIdx);
    const filtered = fromActive.filter(
      (d) => d.key === activeKey || d.key === todayKey || d.total > 0,
    );
    return filtered.length > 0 ? filtered : fromActive.slice(0, 7);
  }, [days, activeKey, todayKey]);

  function handleSelectDay(key: string) {
    setSelectedKey(key);
    window.requestAnimationFrame(() => {
      const section = agendaSectionRefs.current.get(key);
      if (section) {
        section.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    });
  }

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* Horizontal scrollable day strip */}
      <div
        className="no-scrollbar flex shrink-0 gap-1.5 overflow-x-auto border-b border-slate-800/90 pb-2.5 pt-0.5"
        role="listbox"
        aria-label="Jump to date"
      >
        {days.map((d) => {
          const isToday = d.key === todayKey;
          const isSelected = d.key === activeKey;
          const fc = dailyForecastByDate?.[d.key];
          const dotEvents = [...d.allDay, ...d.timed].slice(0, 3);
          return (
            <button
              key={d.key}
              ref={(el) => {
                if (el) stripItemRefs.current.set(d.key, el);
                else stripItemRefs.current.delete(d.key);
              }}
              type="button"
              role="option"
              aria-selected={isSelected}
              onClick={() => handleSelectDay(d.key)}
              className={`flex min-w-[3.35rem] shrink-0 flex-col items-center gap-0.5 rounded-xl border px-2 py-2 transition-colors ${
                isSelected
                  ? "border-sky-400 bg-sky-500/20 text-white shadow-sm"
                  : isToday
                    ? "border-sky-700/80 bg-slate-900/90 text-sky-100"
                    : "border-slate-800/90 bg-slate-900/40 text-slate-300 hover:border-slate-700"
              }`}
            >
              <span
                className={`text-[10px] font-semibold uppercase tracking-wider ${
                  isSelected
                    ? "text-sky-200"
                    : isToday
                      ? "text-sky-300"
                      : "text-slate-400"
                }`}
              >
                {WEEKDAY_SHORT.format(d.date)}
              </span>
              <span className="text-base font-bold leading-tight tabular-nums">
                {d.date.getDate()}
              </span>
              {fc ? (
                <WeatherIcon
                  code={fc.code}
                  className="h-3.5 w-3.5 text-slate-300 opacity-90"
                />
              ) : (
                <span className="h-3.5" aria-hidden />
              )}
              <span className="flex h-1.5 items-center gap-0.5" aria-hidden>
                {dotEvents.map((ev, idx) => (
                  <span
                    key={ev.id ?? `${d.key}-${idx}`}
                    className={`h-1.5 w-1.5 rounded-full ${eventColorDotClass(ev.summary ?? "")}`}
                  />
                ))}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scrollable agenda list */}
      <div
        ref={agendaScrollRef}
        className="board-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-y-contain pt-2.5 pb-2"
      >
        {visibleDays.map((d) => {
          const isToday = d.key === todayKey;
          const isTomorrow = d.key === tomorrowKey;
          const fc = dailyForecastByDate?.[d.key];
          const headingPrefix = isToday
            ? "Today"
            : isTomorrow
              ? "Tomorrow"
              : null;
          const formattedDate = DAY_HEADER_FMT.format(d.date);

          return (
            <section
              key={d.key}
              ref={(el) => {
                if (el) agendaSectionRefs.current.set(d.key, el);
                else agendaSectionRefs.current.delete(d.key);
              }}
              aria-label={headingPrefix ? `${headingPrefix}, ${formattedDate}` : formattedDate}
              className="rounded-xl border border-slate-800/80 bg-slate-950/60"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-800/70 px-3 py-2">
                <div className="flex min-w-0 items-baseline gap-2">
                  {headingPrefix ? (
                    <span
                      className={`text-sm font-bold tracking-tight ${
                        isToday ? "text-sky-300" : "text-slate-100"
                      }`}
                    >
                      {headingPrefix}
                    </span>
                  ) : null}
                  <span
                    className={`truncate text-sm font-medium ${
                      headingPrefix ? "text-slate-400" : "text-slate-100"
                    }`}
                  >
                    {formattedDate}
                  </span>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {fc ? (
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-900/90 px-2 py-0.5 text-xs tabular-nums text-slate-300">
                      <WeatherIcon code={fc.code} className="h-3.5 w-3.5" />
                      <span>{Math.round(fc.maxF)}°</span>
                      <span className="text-slate-500">{Math.round(fc.minF)}°</span>
                    </span>
                  ) : null}
                  {canCreateEvent && onCreateOnDay ? (
                    <button
                      type="button"
                      onClick={() => onCreateOnDay(d.date)}
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700/80 bg-slate-900 text-base font-semibold text-slate-300 hover:border-sky-500/60 hover:text-white"
                      aria-label={`New event on ${formattedDate}`}
                      title={`New event on ${formattedDate}`}
                    >
                      +
                    </button>
                  ) : null}
                </div>
              </div>

              {d.total === 0 ? (
                <p className="px-3 py-3 text-sm text-slate-500">
                  No events scheduled
                </p>
              ) : (
                <ul className="divide-y divide-slate-800/60">
                  {d.allDay.map((ev, idx) => {
                    const src = ev as SourceEvent;
                    const wx = eventDayWeather?.(ev, d.key) ?? null;
                    const summary = ev.summary?.trim() || "(no title)";
                    return (
                      <li key={ev.id ?? `allday-${d.key}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => onSelectEvent(ev)}
                          className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-slate-900/80 active:bg-slate-800/80"
                        >
                          <span
                            className={`mt-1 h-2.5 w-2.5 shrink-0 rounded-full ${eventColorDotClass(summary)}`}
                            aria-hidden
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span
                                className={`inline-flex shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide ${eventBarClass(summary)}`}
                              >
                                All day
                              </span>
                              <span className="min-w-0 flex-1 truncate text-base font-semibold text-white">
                                {summary}
                              </span>
                            </div>
                            {ev.location || (showCalendarSource && src.sourceCalendarSummary) ? (
                              <p className="mt-0.5 truncate text-xs text-slate-400">
                                {[
                                  ev.location,
                                  showCalendarSource ? src.sourceCalendarSummary : null,
                                ]
                                  .filter(Boolean)
                                  .join(" · ")}
                              </p>
                            ) : null}
                          </div>
                          {wx ? (
                            <WeatherIcon
                              code={wx.code}
                              className="mt-0.5 h-5 w-5 shrink-0 text-slate-300"
                            />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                  {d.timed.map((ev, idx) => {
                    const src = ev as SourceEvent;
                    const wx = eventDayWeather?.(ev, d.key) ?? null;
                    const summary = ev.summary?.trim() || "(no title)";
                    const timeRange = formatEventTimeRange(ev, d.date, timeZone);
                    return (
                      <li key={ev.id ?? `timed-${d.key}-${idx}`}>
                        <button
                          type="button"
                          onClick={() => onSelectEvent(ev)}
                          className="flex w-full items-start gap-2.5 px-3 py-2.5 text-left transition-colors hover:bg-slate-900/80 active:bg-slate-800/80"
                        >
                          <span
                            className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${eventColorDotClass(summary)}`}
                            aria-hidden
                          />
                          <div className="min-w-0 flex-1">
                            <p className="line-clamp-2 text-base font-semibold leading-snug text-white">
                              {summary}
                            </p>
                            <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-slate-400">
                              <span className="font-medium tabular-nums text-sky-200/90">
                                {timeRange}
                              </span>
                              {ev.location ? (
                                <span className="truncate">{ev.location}</span>
                              ) : null}
                              {showCalendarSource && src.sourceCalendarSummary ? (
                                <span className="truncate text-slate-500">
                                  {src.sourceCalendarSummary}
                                </span>
                              ) : null}
                            </p>
                          </div>
                          {wx ? (
                            <WeatherIcon
                              code={wx.code}
                              className="mt-0.5 h-5 w-5 shrink-0 text-slate-300"
                            />
                          ) : null}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
