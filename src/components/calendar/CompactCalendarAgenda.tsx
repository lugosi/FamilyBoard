"use client";

import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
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
  timedEventsForCompactDay,
  type GEvent,
} from "@/lib/calendar-layout";
import type { DailyForecast } from "@/lib/weather";

type SourceEvent = GEvent & {
  sourceCalendarSummary?: string;
  sourceCalendarColor?: string | null;
};

type Props = {
  weekStarts: Date[];
  events: GEvent[];
  dailyForecastByDate?: Record<string, DailyForecast>;
  showCalendarSource?: boolean;
  comfortable?: boolean;
  /** IANA zone for timed labels (browser or Pacific). */
  timeZone?: string;
  /** Local YYYY-MM-DD for "today" in the display zone. */
  todayKey?: string;
  /** When set, select this day (e.g. after tapping grid overflow). */
  focusDayKey?: string | null;
  /** Optional scroll container ref (Board resets scroll on range change). */
  scrollRef?: RefObject<HTMLDivElement | null>;
  onSelectEvent: (ev: GEvent) => void;
  onDoubleClickDay?: (day: Date) => void;
};

type DayBucket = {
  day: Date;
  key: string;
  allDay: GEvent[];
  timed: GEvent[];
  total: number;
};

const WEEKDAY_SHORT = new Intl.DateTimeFormat(undefined, { weekday: "short" });

export function CompactCalendarAgenda({
  weekStarts,
  events,
  dailyForecastByDate,
  showCalendarSource = false,
  comfortable = false,
  timeZone,
  todayKey: todayKeyProp,
  focusDayKey,
  scrollRef,
  onSelectEvent,
  onDoubleClickDay,
}: Props) {
  const todayKey = todayKeyProp ?? dateKeyLocal(new Date());
  const internalScrollRef = useRef<HTMLDivElement>(null);
  const agendaScrollRef = scrollRef ?? internalScrollRef;

  const days = useMemo<DayBucket[]>(() => {
    const out: DayBucket[] = [];
    const seen = new Set<string>();
    for (const ws of weekStarts) {
      for (let i = 0; i < 7; i += 1) {
        const day = addDays(ws, i);
        const key = dateKeyLocal(day);
        if (seen.has(key)) continue;
        seen.add(key);
        const allDay = allDayEventsForCompactDay(events, day, timeZone);
        const timed = timedEventsForCompactDay(events, day, timeZone);
        out.push({
          day,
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
  const stripScrollKey = focusedKey ?? defaultSelectedKey;

  function scrollAgendaSection(key: string, behavior: ScrollBehavior) {
    const section = agendaScrollRef.current?.querySelector(
      `[data-agenda-day="${key}"]`,
    );
    section?.scrollIntoView({ behavior, block: "start" });
  }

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
      const section = agendaScrollRef.current?.querySelector(
        `[data-agenda-day="${focusedKey}"]`,
      );
      section?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }, [focusedKey, agendaScrollRef]);

  // Match mobile: from the selected day onward, keep today + days with events.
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
      scrollAgendaSection(key, "smooth");
    });
  }

  const rootText = comfortable
    ? "text-[16px] leading-snug"
    : "text-[15px] leading-snug";

  return (
    <div
      className={`flex h-full min-h-0 w-full min-w-0 flex-col text-slate-200 ${rootText}`}
    >
      {/* Horizontal day strip — same interaction as MobileCalendarAgenda */}
      <div
        className="no-scrollbar mb-2 flex shrink-0 gap-1.5 overflow-x-auto border-b border-slate-800/90 pb-2.5"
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
                {WEEKDAY_SHORT.format(d.day)}
              </span>
              <span className="text-base font-bold leading-tight tabular-nums">
                {d.day.getDate()}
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

      <div
        ref={agendaScrollRef}
        className="board-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto rounded-lg border border-slate-800 bg-black"
      >
        {visibleDays.length === 0 ? (
          <p className="p-4 text-slate-400">No events in this range.</p>
        ) : (
          visibleDays.map(({ day, key, allDay, timed, total }) => {
            const today = key === todayKey;
            const weekend = day.getDay() === 0 || day.getDay() === 6;
            const forecast = dailyForecastByDate?.[key];
            return (
              <div
                key={key}
                data-agenda-day={key}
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
                  {total === 0 ? (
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
