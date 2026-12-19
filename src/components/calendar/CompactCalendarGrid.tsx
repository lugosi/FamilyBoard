"use client";

import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type MouseEvent,
} from "react";
import { WeatherIcon } from "@/components/WeatherIcon";
import {
  addDays,
  bucketCompactEventsByDayKeys,
  dateKeyLocal,
  displayInstantForTimedOnDay,
  eventColorDotClass,
  formatCompactTime,
  eventBarClass,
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
  /** Open this day's full event list (Agenda) from grid overflow labels. */
  onOpenDayOverflow?: (dayKey: string) => void;
};

type SourceEvent = GEvent & {
  sourceCalendarSummary?: string;
  sourceCalendarColor?: string | null;
};

type DayChip = {
  ev: GEvent;
  timeLabel?: string;
  wx: EventDayWeather | null;
};

type DayModel = {
  key: string;
  dayIndex: number;
  day: Date;
  today: boolean;
  weekend: boolean;
  dayLabel: string;
  dayNum: number;
  forecast: DailyForecast | undefined;
  allDay: DayChip[];
  allDayMore: number;
  timed: DayChip[];
  timedMore: number;
};

/**
 * Memoized 3-week grid. Parent Board re-renders on widget polls; without
 * memo + stable event refs the day cells re-filter/re-paint the full list.
 * Day models are precomputed (bucket + time labels + weather) so paint is
 * mostly DOM, not Intl/filter work.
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
  onOpenDayOverflow,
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

  const dayKeys = useMemo(() => {
    const keys: string[] = [];
    for (const ws of weekStarts) {
      for (let i = 0; i < 7; i++) {
        keys.push(dateKeyLocal(addDays(ws, i)));
      }
    }
    return keys;
  }, [weekStarts]);

  const eventsByDay = useMemo(
    () => bucketCompactEventsByDayKeys(events, dayKeys, timeZone),
    [events, dayKeys, timeZone],
  );

  const weekModels = useMemo(() => {
    return weekStarts.map((ws) => {
      const days: DayModel[] = [];
      for (let dayIndex = 0; dayIndex < 7; dayIndex++) {
        const d = addDays(ws, dayIndex);
        const key = dateKeyLocal(d);
        const bucket = eventsByDay.get(key);
        const allDayList = bucket?.allDay ?? [];
        const visibleAllDay = allDayList.slice(0, visibleAllDayLimit);
        const list = bucket?.timed ?? [];
        const visibleTimed = list.slice(0, VISIBLE_TIMED);
        days.push({
          key,
          dayIndex,
          day: d,
          today: key === todayKey,
          weekend: dayIndex >= 5,
          dayLabel:
            d.getDate() === 1
              ? d.toLocaleDateString(undefined, {
                  month: "short",
                  day: "numeric",
                })
              : String(d.getDate()),
          dayNum: d.getDate(),
          forecast: dailyForecastByDate?.[key],
          allDay: visibleAllDay.map((ev) => ({
            ev,
            wx: eventDayWeather?.(ev, key) ?? null,
          })),
          allDayMore: allDayList.length - visibleAllDay.length,
          timed: visibleTimed.map((ev) => ({
            ev,
            timeLabel: formatCompactTime(
              displayInstantForTimedOnDay(ev, d, timeZone),
              timeZone,
            ),
            wx: eventDayWeather?.(ev, key) ?? null,
          })),
          timedMore: list.length - visibleTimed.length,
        });
      }
      return { weekKey: ws.getTime(), days };
    });
  }, [
    weekStarts,
    eventsByDay,
    visibleAllDayLimit,
    todayKey,
    dailyForecastByDate,
    eventDayWeather,
    timeZone,
  ]);

  const rootText = comfortable
    ? "text-[15px] leading-snug text-slate-200 sm:text-[16px]"
    : "text-[14px] leading-snug text-slate-200 sm:text-[15px]";
  const headText = comfortable
    ? "py-2 text-[14px] font-medium tracking-wide text-slate-500 sm:text-[15px]"
    : "py-1.5 text-[13px] font-medium tracking-wide text-slate-500 sm:text-[14px]";

  const onGridDoubleClick = useCallback(
    (e: MouseEvent<HTMLDivElement>) => {
      if (!onDoubleClickDay) return;
      const target = e.target as HTMLElement | null;
      if (!target) return;
      // Ignore double-clicks that started on an event chip or overflow label.
      if (target.closest("[data-cal-event], [data-cal-overflow]")) return;
      const cell = target.closest("[data-day-key]") as HTMLElement | null;
      const key = cell?.dataset.dayKey;
      if (!key) return;
      for (const week of weekModels) {
        for (const day of week.days) {
          if (day.key === key) {
            onDoubleClickDay(day.day);
            return;
          }
        }
      }
    },
    [onDoubleClickDay, weekModels],
  );

  return (
    <div
      className={`fb-cal-grid flex h-full min-h-0 w-full min-w-0 flex-col overflow-hidden rounded-lg border border-slate-800 bg-slate-950 ${rootText}`}
      onDoubleClick={onDoubleClickDay ? onGridDoubleClick : undefined}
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
        {weekModels.map((week) => (
          <div
            key={week.weekKey}
            className="flex min-h-0 min-w-0 flex-1 flex-col border-b border-slate-800 last:border-b-0"
          >
            <div className="grid min-h-0 min-w-0 flex-1 grid-cols-7 grid-rows-[minmax(0,1fr)] divide-x divide-slate-800/90">
              {week.days.map((day) => (
                <CompactDayCell
                  key={day.key}
                  day={day}
                  comfortable={comfortable}
                  showCalendarSource={showCalendarSource}
                  canCreate={Boolean(onDoubleClickDay)}
                  onSelectEvent={onSelectEvent}
                  onOpenDayOverflow={onOpenDayOverflow}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
});

const CompactDayCell = memo(function CompactDayCell({
  day,
  comfortable,
  showCalendarSource,
  canCreate,
  onSelectEvent,
  onOpenDayOverflow,
}: {
  day: DayModel;
  comfortable: boolean;
  showCalendarSource: boolean;
  canCreate: boolean;
  onSelectEvent: (ev: GEvent) => void;
  onOpenDayOverflow?: (dayKey: string) => void;
}) {
  const dayMinH = comfortable
    ? "min-h-[4.5rem] sm:min-h-[4.75rem]"
    : "min-h-[4rem] sm:min-h-[4.25rem]";

  return (
    <div
      data-day-key={day.key}
      className={`fb-cal-day flex h-full min-h-0 min-w-0 flex-col gap-px overflow-hidden p-0.5 ${dayMinH} ${
        day.today ? "bg-slate-900/40" : day.weekend ? "bg-slate-900/25" : ""
      } ${canCreate ? "cursor-cell" : ""}`}
    >
      <div
        className={`flex shrink-0 items-center justify-center gap-1.5 ${
          comfortable ? "min-h-16 py-0.5" : "min-h-14 py-0.5"
        }`}
      >
        {day.today ? (
          <span
            className={`flex shrink-0 items-center justify-center rounded-full bg-sky-600 font-semibold text-white ${
              comfortable ? "h-9 w-9 text-lg" : "h-8 w-8 text-base"
            }`}
          >
            {day.dayNum}
          </span>
        ) : (
          <span
            className={`flex shrink-0 items-center justify-center font-medium leading-none text-slate-300 ${
              comfortable
                ? "h-9 min-w-[2.25rem] text-lg"
                : "h-8 min-w-[2rem] text-base"
            }`}
          >
            {day.dayLabel}
          </span>
        )}
        {day.forecast ? (
          <div
            className="flex shrink-0 flex-col items-center leading-none"
            title={`High ${Math.round(day.forecast.maxF)}° / low ${Math.round(day.forecast.minF)}°`}
          >
            <WeatherIcon
              code={day.forecast.code}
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
                {Math.round(day.forecast.maxF)}°
              </span>
              <span className="text-slate-500">/</span>
              <span className="text-slate-400">
                {Math.round(day.forecast.minF)}°
              </span>
            </span>
          </div>
        ) : null}
      </div>
      <div className="flex min-h-0 flex-1 flex-col gap-px overflow-hidden">
        {day.allDay.map((chip) => (
          <button
            key={chip.ev.id ?? `${day.key}-all-${chip.ev.summary ?? "untitled"}`}
            type="button"
            data-cal-event=""
            onClick={() => onSelectEvent(chip.ev)}
            onDoubleClick={(e) => e.stopPropagation()}
            className={`flex min-w-0 items-center gap-0.5 rounded text-left font-semibold ${
              day.today
                ? comfortable
                  ? "px-1.5 py-1 text-[15px]"
                  : "px-1.5 py-0.5 text-[14px]"
                : comfortable
                  ? "px-1 py-px text-[13px] font-medium"
                  : "px-1 py-px text-[12px] font-medium"
            } ${eventBarClass(chip.ev.summary)}`}
            style={
              showCalendarSource
                ? sourceCalendarBarStyle(chip.ev as SourceEvent)
                : undefined
            }
            title={
              chip.wx?.label
                ? `${chip.ev.summary ?? ""} · ${chip.wx.label}`
                : (chip.ev.summary ?? "")
            }
          >
            <span className="min-w-0 flex-1 truncate">
              {showCalendarSource
                ? `${shortCalendarLabel(chip.ev as SourceEvent)} `
                : ""}
              {chip.ev.summary || "(no title)"}
            </span>
            {chip.wx ? (
              <WeatherIcon
                code={chip.wx.code}
                className="h-4 w-4 shrink-0 text-white/95"
              />
            ) : null}
          </button>
        ))}
        {day.timed.map((chip) => (
          <button
            key={chip.ev.id ?? `${day.key}-${chip.ev.start?.dateTime}`}
            type="button"
            data-cal-event=""
            onClick={() => onSelectEvent(chip.ev)}
            onDoubleClick={(e) => e.stopPropagation()}
            className="flex min-w-0 items-center gap-0.5 rounded px-px text-left hover:bg-white/5"
            title={
              chip.wx?.label
                ? `${chip.ev.summary ?? ""} · ${chip.wx.label}`
                : undefined
            }
          >
            <span
              className={`h-2 w-2 shrink-0 rounded-full ${
                showCalendarSource ? "" : eventColorDotClass(chip.ev.summary)
              }`}
              style={
                showCalendarSource
                  ? sourceCalendarDotStyle(chip.ev as SourceEvent)
                  : undefined
              }
            />
            <span
              className={`min-w-0 flex-1 truncate text-slate-200 ${
                comfortable ? "text-[15px]" : "text-[14px]"
              }`}
            >
              <span className="text-slate-500">{chip.timeLabel} </span>
              {showCalendarSource ? (
                <span className="text-slate-400">
                  {shortCalendarLabel(chip.ev as SourceEvent)}{" "}
                </span>
              ) : null}
              {chip.ev.summary || "(no title)"}
            </span>
            {chip.wx ? (
              <WeatherIcon
                code={chip.wx.code}
                className="h-4 w-4 shrink-0 text-sky-200"
              />
            ) : null}
          </button>
        ))}
      </div>
      {day.allDayMore > 0 || day.timedMore > 0 ? (
        <div className="mt-auto shrink-0">
          <DayOverflowLabel
            count={day.allDayMore + day.timedMore}
            suffix={day.timedMore === 0 ? " more all-day" : " more"}
            dayKey={day.key}
            comfortable={comfortable}
            onOpenDayOverflow={onOpenDayOverflow}
          />
        </div>
      ) : null}
    </div>
  );
});

function DayOverflowLabel({
  count,
  suffix,
  dayKey,
  comfortable,
  onOpenDayOverflow,
}: {
  count: number;
  suffix: string;
  dayKey: string;
  comfortable: boolean;
  onOpenDayOverflow?: (dayKey: string) => void;
}) {
  const className = `shrink-0 pl-2 text-left text-slate-500 ${
    comfortable ? "text-[13px]" : "text-[12px]"
  } ${onOpenDayOverflow ? "cursor-pointer hover:text-slate-300" : ""}`;
  const label = `${count}${suffix}`;
  if (!onOpenDayOverflow) {
    return <span className={className}>{label}</span>;
  }
  return (
    <button
      type="button"
      data-cal-overflow=""
      className={className}
      aria-label={`Show ${count}${suffix} on ${dayKey}`}
      onClick={() => onOpenDayOverflow(dayKey)}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {label}
    </button>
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
