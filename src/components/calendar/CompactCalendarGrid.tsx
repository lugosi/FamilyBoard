"use client";

import { memo, useEffect, useMemo, useState } from "react";
import { WeatherIcon } from "@/components/WeatherIcon";
import {
  addDays,
  allDayEventsForCompactDay,
  dateKeyLocal,
  displayInstantForTimedOnDay,
  eventColorDotClass,
  formatCompactTime,
  eventBarClass,
  timedEventsForCompactDay,
  type GEvent,
} from "@/lib/calendar-layout";
import type { DailyForecast } from "@/lib/weather";

const WEEKDAY = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
const VISIBLE_TIMED = 4;

export type EventDayWeather = {
  code: number;
  maxF?: number;
  minF?: number;
  label?: string;
};

type Props = {
  weekStarts: Date[];
  events: GEvent[];
  /** Local YYYY-MM-DD keys from Open-Meteo daily forecast. */
  dailyForecastByDate?: Record<string, DailyForecast>;
  /** Per-event location weather for the day cell being rendered. */
  eventDayWeather?: (ev: GEvent, dateKey: string) => EventDayWeather | null;
  showCalendarSource?: boolean;
  /** Larger type and day cells when the layout has extra vertical room (e.g. alert dismissed). */
  comfortable?: boolean;
  /** IANA zone for "today" + timed event placement/labels (browser or Pacific). */
  timeZone?: string;
  /** Precomputed today key so day cells do not allocate `new Date()` each render. */
  todayKey?: string;
  onSelectEvent: (ev: GEvent) => void;
  onDoubleClickDay?: (day: Date) => void;
};

type SourceEvent = GEvent & {
  sourceCalendarSummary?: string;
  sourceCalendarColor?: string | null;
};

type DayBucket = {
  allDay: GEvent[];
  timed: GEvent[];
};

/**
 * Memoized 3-week grid. Parent Board re-renders on every widget poll; without
 * memo + stable event refs the day cells re-filter the full event list ~21×.
 */
export const CompactCalendarGrid = memo(function CompactCalendarGrid({
  weekStarts,
  events,
  dailyForecastByDate,
  eventDayWeather,
  showCalendarSource = false,
  comfortable = false,
  timeZone,
  todayKey: todayKeyProp,
  onSelectEvent,
  onDoubleClickDay,
}: Props) {
  const [visibleAllDayLimit, setVisibleAllDayLimit] = useState(2);

  useEffect(() => {
    function updateLimit() {
      const w = window.innerWidth;
      if (w < 640) {
        setVisibleAllDayLimit(1);
        return;
      }
      if (w < 1024) {
        setVisibleAllDayLimit(2);
        return;
      }
      setVisibleAllDayLimit(3);
    }
    updateLimit();
    window.addEventListener("resize", updateLimit);
    return () => window.removeEventListener("resize", updateLimit);
  }, []);

  const todayKey = todayKeyProp ?? dateKeyLocal(new Date());

  const eventsByDay = useMemo(() => {
    const map = new Map<string, DayBucket>();
    for (const ws of weekStarts) {
      for (let i = 0; i < 7; i++) {
        const d = addDays(ws, i);
        const key = dateKeyLocal(d);
        if (map.has(key)) continue;
        map.set(key, {
          allDay: allDayEventsForCompactDay(events, d, timeZone),
          timed: timedEventsForCompactDay(events, d, timeZone),
        });
      }
    }
    return map;
  }, [weekStarts, events, timeZone]);

  const rootText = comfortable
    ? "text-[15px] leading-snug text-slate-200 sm:text-[16px]"
    : "text-[14px] leading-snug text-slate-200 sm:text-[15px]";
  const headText = comfortable
    ? "py-2 text-[14px] font-medium tracking-wide text-slate-500 sm:text-[15px]"
    : "py-1.5 text-[13px] font-medium tracking-wide text-slate-500 sm:text-[14px]";

  return (
    <div
      className={`flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-950 ${rootText}`}
    >
      <div className="grid shrink-0 grid-cols-7 border-b border-slate-700/90">
        {WEEKDAY.map((d, idx) => (
          <div
            key={d}
            className={`border-l border-slate-800 text-center first:border-l-0 ${
              idx >= 5 ? "bg-slate-900/45" : ""
            } ${headText}`}
          >
            {d}
          </div>
        ))}
      </div>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {weekStarts.map((ws) => (
          <div key={ws.getTime()} className="flex min-h-0 min-w-0 flex-1 flex-col">
            <CompactWeekBlock
              weekStartMonday={ws}
              eventsByDay={eventsByDay}
              dailyForecastByDate={dailyForecastByDate}
              eventDayWeather={eventDayWeather}
              visibleAllDayLimit={visibleAllDayLimit}
              showCalendarSource={showCalendarSource}
              comfortable={comfortable}
              timeZone={timeZone}
              todayKey={todayKey}
              onSelectEvent={onSelectEvent}
              onDoubleClickDay={onDoubleClickDay}
            />
          </div>
        ))}
      </div>
    </div>
  );
});

function CompactWeekBlock({
  weekStartMonday,
  eventsByDay,
  dailyForecastByDate,
  eventDayWeather,
  visibleAllDayLimit,
  showCalendarSource,
  comfortable,
  timeZone,
  todayKey,
  onSelectEvent,
  onDoubleClickDay,
}: {
  weekStartMonday: Date;
  eventsByDay: Map<string, DayBucket>;
  dailyForecastByDate?: Record<string, DailyForecast>;
  eventDayWeather?: (ev: GEvent, dateKey: string) => EventDayWeather | null;
  visibleAllDayLimit: number;
  showCalendarSource: boolean;
  comfortable: boolean;
  timeZone?: string;
  todayKey: string;
  onSelectEvent: (ev: GEvent) => void;
  onDoubleClickDay?: (day: Date) => void;
}) {
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col border-b border-slate-800 last:border-b-0">
      <div className="grid min-h-0 min-w-0 flex-1 grid-cols-7 grid-rows-[minmax(0,1fr)] divide-x divide-slate-800/90">
        {Array.from({ length: 7 }, (_, dayIndex) => {
          const weekend = dayIndex >= 5;
          const d = addDays(weekStartMonday, dayIndex);
          const key = dateKeyLocal(d);
          const today = key === todayKey;
          const bucket = eventsByDay.get(key);
          const allDayList = bucket?.allDay ?? [];
          const visibleAllDay = allDayList.slice(0, visibleAllDayLimit);
          const allDayMore = allDayList.length - visibleAllDay.length;
          const list = bucket?.timed ?? [];
          const visible = list.slice(0, VISIBLE_TIMED);
          const more = list.length - visible.length;

          const dayLabel =
            d.getDate() === 1
              ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" })
              : String(d.getDate());
          const dayForecast = dailyForecastByDate?.[key];

          const dayMinH = comfortable
            ? "min-h-[4.5rem] sm:min-h-[4.75rem]"
            : "min-h-[4rem] sm:min-h-[4.25rem]";

          return (
            <div
              key={key}
              className={`flex h-full min-h-0 min-w-0 flex-col gap-px p-0.5 ${dayMinH} ${
                today ? "bg-slate-900/40" : weekend ? "bg-slate-900/25" : ""
              } ${onDoubleClickDay ? "cursor-cell" : ""}`}
              onDoubleClick={
                onDoubleClickDay
                  ? () => {
                      onDoubleClickDay(d);
                    }
                  : undefined
              }
            >
              <div
                className={`flex shrink-0 items-center justify-center gap-1.5 ${
                  comfortable ? "min-h-16 py-0.5" : "min-h-14 py-0.5"
                }`}
              >
                {today ? (
                  <span
                    className={`flex shrink-0 items-center justify-center rounded-full bg-sky-600 font-semibold text-white ${
                      comfortable
                        ? "h-9 w-9 text-lg"
                        : "h-8 w-8 text-base"
                    }`}
                  >
                    {d.getDate()}
                  </span>
                ) : (
                  <span
                    className={`flex shrink-0 items-center justify-center font-medium leading-none text-slate-300 ${
                      comfortable ? "h-9 min-w-[2.25rem] text-lg" : "h-8 min-w-[2rem] text-base"
                    }`}
                  >
                    {dayLabel}
                  </span>
                )}
                {dayForecast ? (
                  <div
                    className="flex shrink-0 flex-col items-center leading-none"
                    title={`High ${Math.round(dayForecast.maxF)}° / low ${Math.round(dayForecast.minF)}°`}
                  >
                    <WeatherIcon
                      code={dayForecast.code}
                      className={
                        comfortable
                          ? "h-9 w-9 shrink-0 text-sky-300"
                          : "h-8 w-8 shrink-0 text-sky-300"
                      }
                    />
                    <span
                      className={`mt-0.5 whitespace-nowrap tabular-nums ${
                        comfortable ? "text-[11px]" : "text-[10px]"
                      }`}
                    >
                      <span className="font-medium text-slate-200">
                        {Math.round(dayForecast.maxF)}°
                      </span>
                      <span className="text-slate-500">/</span>
                      <span className="text-slate-400">{Math.round(dayForecast.minF)}°</span>
                    </span>
                  </div>
                ) : null}
              </div>
              <div className="flex min-h-0 flex-1 flex-col gap-px">
                {visibleAllDay.map((ev) => {
                  const wx = eventDayWeather?.(ev, key) ?? null;
                  return (
                    <button
                      key={ev.id ?? `${key}-all-${ev.summary ?? "untitled"}`}
                      type="button"
                      onClick={() => onSelectEvent(ev)}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className={`flex min-w-0 items-center gap-0.5 rounded text-left font-semibold ${
                        today
                          ? comfortable
                            ? "px-1.5 py-1 text-[15px]"
                            : "px-1.5 py-0.5 text-[14px]"
                          : comfortable
                            ? "px-1 py-px text-[13px] font-medium"
                            : "px-1 py-px text-[12px] font-medium"
                      } ${eventBarClass(ev.summary)}`}
                      style={
                        showCalendarSource
                          ? sourceCalendarBarStyle(ev as SourceEvent)
                          : undefined
                      }
                      title={
                        wx?.label
                          ? `${ev.summary ?? ""} · ${wx.label}`
                          : (ev.summary ?? "")
                      }
                    >
                      <span className="min-w-0 flex-1 truncate">
                        {showCalendarSource ? `${shortCalendarLabel(ev as SourceEvent)} ` : ""}
                        {ev.summary || "(no title)"}
                      </span>
                      {wx ? (
                        <WeatherIcon
                          code={wx.code}
                          className="h-4 w-4 shrink-0 text-white/95"
                        />
                      ) : null}
                    </button>
                  );
                })}
                {allDayMore > 0 ? (
                  <span
                    className={`pl-2 text-slate-500 ${
                      comfortable ? "text-[13px]" : "text-[12px]"
                    }`}
                  >
                    {allDayMore} more all-day
                  </span>
                ) : null}
                {visible.map((ev) => {
                  const t = displayInstantForTimedOnDay(ev, d, timeZone);
                  const wx = eventDayWeather?.(ev, key) ?? null;
                  return (
                    <button
                      key={ev.id ?? `${key}-${ev.start?.dateTime}`}
                      type="button"
                      onClick={() => onSelectEvent(ev)}
                      onDoubleClick={(e) => e.stopPropagation()}
                      className="flex min-w-0 items-center gap-0.5 rounded px-px text-left hover:bg-white/5"
                      title={
                        wx?.label
                          ? `${ev.summary ?? ""} · ${wx.label}`
                          : undefined
                      }
                    >
                      <span
                        className={`h-2 w-2 shrink-0 rounded-full ${
                          showCalendarSource
                            ? ""
                            : eventColorDotClass(ev.summary)
                        }`}
                        style={
                          showCalendarSource
                            ? sourceCalendarDotStyle(ev as SourceEvent)
                            : undefined
                        }
                      />
                      <span
                        className={`min-w-0 flex-1 truncate text-slate-200 ${
                          comfortable ? "text-[15px]" : "text-[14px]"
                        }`}
                      >
                        <span className="text-slate-500">
                          {formatCompactTime(t, timeZone)}{" "}
                        </span>
                        {showCalendarSource ? (
                          <span className="text-slate-400">
                            {shortCalendarLabel(ev as SourceEvent)}{" "}
                          </span>
                        ) : null}
                        {ev.summary || "(no title)"}
                      </span>
                      {wx ? (
                        <WeatherIcon
                          code={wx.code}
                          className="h-4 w-4 shrink-0 text-sky-200"
                        />
                      ) : null}
                    </button>
                  );
                })}
                {more > 0 ? (
                  <span
                    className={`pl-2 text-slate-500 ${comfortable ? "text-[13px]" : "text-[12px]"}`}
                  >
                    {more} more
                  </span>
                ) : null}
              </div>
            </div>
          );
        })}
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
