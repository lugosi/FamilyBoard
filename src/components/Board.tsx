"use client";

import {
  forwardRef,
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";
import { useSearchParams } from "next/navigation";
import { CompactCalendarAgenda } from "@/components/calendar/CompactCalendarAgenda";
import { CompactCalendarGrid } from "@/components/calendar/CompactCalendarGrid";
import { MobileCalendarAgenda } from "@/components/calendar/MobileCalendarAgenda";
import type { BoardMobilePane } from "@/lib/mobile-nav";
import { EventDateTimePicker } from "@/components/calendar/EventDateTimePicker";
import {
  EventRepeatFields,
  type BoardRepeat,
} from "@/components/calendar/EventRepeatFields";
import {
  normalizeRecurrence,
  weekdayCodeFromDateKey,
  type WeekdayCode,
} from "@/lib/calendar-recurrence";
import { calendarEventToChatAttachment } from "@/lib/calendar-chat-clip";
import {
  addDays,
  dateKeyLocal,
  DEFAULT_HOME_CALENDAR_WEEKS,
  defaultCalendarRangeKeys,
  enumerateWeekStarts,
  eventBarClass,
  eventInclusiveDateKeys,
  eventOverlapsLocalDay,
  eventsOverlappingLocalDay,
  getEventBounds,
  isDefaultWeeksRange,
  todaySnapshotTimedBounds,
  parseLocalDateKey,
  rangeCoversDateKey,
  rangeKeysToIso,
  shiftCalendarRangeByMonth,
  startOfDay,
  type CalendarRangeKeys,
  type GEvent,
} from "@/lib/calendar-layout";
import type { ChatAttachment } from "@/lib/tabular";
import { WeatherDayParts } from "@/components/WeatherDayParts";
import { WeatherIcon } from "@/components/WeatherIcon";
import {
  dailyForecastByDate,
  forecastDateKey,
  isNightForWeatherIcon,
  isNightGreyscaleActive,
  summarizeWeatherDayParts,
  type DailyForecast,
  type SunTimes,
  type WeatherHourlyPoint,
} from "@/lib/weather";
import { wmoLabel } from "@/lib/wmo";
import { IndoorClimateCharts } from "@/components/IndoorClimateCharts";
import { NestThermostatControls } from "@/components/NestThermostatControls";
import { NestPresenceHeatStatus } from "@/components/NestPresenceHeatStatus";
import { OnekoLoadingCue } from "@/components/OnekoLoadingCue";
import type { ThermostatState } from "@/lib/nest-thermostat";
import { nightWindowFromSettings } from "@/lib/board-settings";
import { useBoardSettings } from "@/components/useBoardSettings";
import { TimeZoneSwitch } from "@/components/TimeZoneSwitch";
import { useDisplayTimeZone } from "@/components/useDisplayTimeZone";
import { useDocumentVisible } from "@/components/useDocumentVisible";
import { useScrollClickGuard } from "@/components/useScrollClickGuard";
import {
  FAMILY_TIME_ZONE,
  addDateKeyDays,
  dateKeyInTimeZone,
  datetimeLocalForDateKey,
  datetimeLocalInZone,
  formatDateInZone,
  formatTimeInZone,
  instantFromNaiveLocal,
  isoFromDatetimeLocalInZone,
  remapDatetimeLocalZone,
  shortTimeZoneName,
} from "@/lib/display-timezone";
import type { ClimateHistorySample } from "@/lib/nest-climate-history";
import {
  BOARD_WIDGET_KEYS,
  BOARD_WIDGET_META,
  boardColumnKeys,
  defaultBoardWidgetLayout,
  moveBoardWidget,
  normalizeBoardWidgetLayout,
  setBoardWidgetEnabled,
  type BoardWidgetKey,
  type BoardWidgetLayout,
} from "@/lib/board-widget-layout";
import {
  boardSnapshotScope,
  calendarSnapshotMatches,
  readBoardSnapshotCache,
  writeBoardSnapshotCache,
} from "@/lib/board-snapshot-cache";
import { reportBoardObs, timedFetch } from "@/lib/obs-client";
import {
  isSpotifyUnreachableNotice,
  spotifyPlaybackAfterPollFailure,
  spotifyUserFacingError,
  SPOTIFY_UNREACHABLE_NOTICE,
} from "@/lib/spotify-error-format";
import {
  classifyObsOutcome,
  type ObsPart,
} from "@/lib/obs-format";
import { setUxActor, trackUx } from "@/lib/ux-client";
import { sanitizeUxActionKey } from "@/lib/ux-format";

type HueArea = {
  id: string;
  name: string;
  on: boolean;
  type: string;
  brightness?: number;
};

type Status = {
  googleLinked: boolean;
  googleConfigured: boolean;
  nestConfigured?: boolean;
  spotifyLinked: boolean;
  spotifyConfigured: boolean;
  /** `null` when legacy tokens omit scope; `false` means re-link for Web Player. */
  spotifyHasStreamingScope?: boolean | null;
  hueReady: boolean;
  hueBridgeIp: string | null;
  huePaired: boolean;
  weatherConfigured: boolean;
  catlinkConfigured?: boolean;
  catlinkLinked?: boolean;
  petlibroConfigured?: boolean;
  petlibroLinked?: boolean;
  presenceConfigured?: boolean;
  chatSessionsEnabled?: boolean;
  signedInGoogle?: { email: string; name: string } | null;
};

type PresenceSnapshot = {
  configured?: boolean;
  updatedAt?: string | null;
  source?: string | null;
  people?: {
    personPath: string;
    name: string;
    home: boolean;
    lastSeenAt: string | null;
    method: "wifi";
  }[];
  homeCount?: number;
  awayCount?: number;
  trackedCount?: number;
};

type CalendarOption = {
  id: string;
  summary: string;
  primary: boolean;
  selected: boolean;
  accessRole: string;
  backgroundColor: string | null;
};

type CalendarEvent = GEvent & {
  sourceCalendarId?: string;
  sourceCalendarSummary?: string;
  sourceCalendarColor?: string | null;
};

type IndoorClimate = {
  temperatureF?: number | null;
  humidity?: number | null;
  heatSetpointF?: number | null;
  deviceName?: string | null;
  hasData?: boolean;
  error?: string;
  history?: ClimateHistorySample[];
  thermostats?: ThermostatState[];
};

type SpotifyDevice = {
  id?: string;
  is_active?: boolean;
  is_restricted?: boolean;
  name?: string;
  type?: string;
  volume_percent?: number;
};

type SpotifyPlayback = {
  is_playing?: boolean;
  progress_ms?: number;
  item?: {
    id?: string;
    name?: string;
    duration_ms?: number;
    album?: { name?: string; images?: Array<{ url?: string }> };
    artists?: Array<{ name?: string }>;
  };
  device?: SpotifyDevice;
};

/** Fields that should re-render Board; progress alone is owned by SpotifyProgressSeek. */
function spotifyPlaybackBoardKey(p: SpotifyPlayback | null | undefined): string {
  if (!p) return "";
  const item = p.item;
  const device = p.device;
  return [
    p.is_playing ? "1" : "0",
    item?.id ?? "",
    item?.name ?? "",
    item?.duration_ms ?? "",
    device?.id ?? "",
    device?.name ?? "",
    device?.volume_percent ?? "",
    device?.is_active ? "1" : "0",
  ].join("\u001f");
}

function shouldApplySpotifyPlayback(
  prev: SpotifyPlayback | null,
  next: SpotifyPlayback | null,
): boolean {
  if (spotifyPlaybackBoardKey(prev) !== spotifyPlaybackBoardKey(next)) return true;
  // Re-anchor progress when the seek bar would otherwise drift (~15s).
  const prevMs = Number(prev?.progress_ms ?? 0);
  const nextMs = Number(next?.progress_ms ?? 0);
  return Math.abs(nextMs - prevMs) >= 15_000;
}

function spotifyPollErrorNotice(error: string | undefined): string | null {
  if (!error) return null;
  return spotifyUserFacingError(error);
}

function clearSpotifyUnreachableNotice(prev: string | null): string | null {
  return isSpotifyUnreachableNotice(prev) ? null : prev;
}

/** Layout effect on the client; useEffect during SSR so React does not warn. */
const useClientLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

const AUTH_STATUS_CACHE_KEY = "familyboard_auth_status_v1";
const authStatusCacheListeners = new Set<() => void>();

function isAuthStatusShape(value: unknown): value is Status {
  if (!value || typeof value !== "object") return false;
  const s = value as Record<string, unknown>;
  // Core flags that drive setup KEY copy — optional fields may be absent on older caches.
  return (
    typeof s.googleLinked === "boolean" &&
    typeof s.googleConfigured === "boolean" &&
    typeof s.spotifyLinked === "boolean" &&
    typeof s.spotifyConfigured === "boolean" &&
    typeof s.hueReady === "boolean" &&
    typeof s.huePaired === "boolean" &&
    typeof s.weatherConfigured === "boolean"
  );
}

let cachedAuthStatusMemory: { raw: string | null; parsed: Status | null } = {
  raw: null,
  parsed: null,
};

/** Soft-cache last auth/config status so remounts skip the XXXX_KEY flash. */
function readCachedAuthStatus(): Status | null {
  try {
    if (typeof window === "undefined") return null;
    const raw = sessionStorage.getItem(AUTH_STATUS_CACHE_KEY);
    if (raw === cachedAuthStatusMemory.raw) {
      return cachedAuthStatusMemory.parsed;
    }
    if (!raw) {
      cachedAuthStatusMemory = { raw: null, parsed: null };
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    const valid = isAuthStatusShape(parsed) ? parsed : null;
    cachedAuthStatusMemory = { raw, parsed: valid };
    return valid;
  } catch {
    return null;
  }
}

function writeCachedAuthStatus(s: Status) {
  try {
    if (typeof window === "undefined") return;
    if (statusBoardKey(readCachedAuthStatus()) === statusBoardKey(s)) return;
    const raw = JSON.stringify(s);
    sessionStorage.setItem(AUTH_STATUS_CACHE_KEY, raw);
    cachedAuthStatusMemory = { raw, parsed: s };
    authStatusCacheListeners.forEach((listener) => listener());
  } catch {
    /* private mode / quota — ignore */
  }
}

function subscribeAuthStatusCache(onStoreChange: () => void) {
  authStatusCacheListeners.add(onStoreChange);
  return () => {
    authStatusCacheListeners.delete(onStoreChange);
  };
}

function getAuthStatusCacheServerSnapshot(): Status | null {
  return null;
}

/** Stable key for Status — poll JSON always allocates a new object. */
function statusBoardKey(s: Status | null | undefined): string {
  if (!s) return "";
  return [
    s.googleLinked ? "1" : "0",
    s.googleConfigured ? "1" : "0",
    s.nestConfigured ? "1" : "0",
    s.spotifyLinked ? "1" : "0",
    s.spotifyConfigured ? "1" : "0",
    s.spotifyHasStreamingScope === false
      ? "0"
      : s.spotifyHasStreamingScope === true
        ? "1"
        : "x",
    s.hueReady ? "1" : "0",
    s.hueBridgeIp ?? "",
    s.huePaired ? "1" : "0",
    s.weatherConfigured ? "1" : "0",
    s.catlinkConfigured ? "1" : "0",
    s.catlinkLinked ? "1" : "0",
    s.petlibroConfigured ? "1" : "0",
    s.petlibroLinked ? "1" : "0",
    s.presenceConfigured ? "1" : "0",
    s.chatSessionsEnabled ? "1" : "0",
    s.signedInGoogle?.email ?? "",
  ].join("\u001f");
}

function calendarEventBoardKey(ev: CalendarEvent): string {
  return [
    ev.id ?? "",
    ev.etag ?? ev.updated ?? "",
    ev.summary ?? "",
    ev.start?.dateTime ?? ev.start?.date ?? "",
    ev.end?.dateTime ?? ev.end?.date ?? "",
    ev.location ?? "",
    ev.sourceCalendarId ?? "",
    ev.sourceCalendarColor ?? "",
  ].join("\u001f");
}

function sameCalendarEvents(a: CalendarEvent[], b: CalendarEvent[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (calendarEventBoardKey(a[i]!) !== calendarEventBoardKey(b[i]!)) return false;
  }
  return true;
}

function sameCalendarOptions(a: CalendarOption[], b: CalendarOption[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!;
    const y = b[i]!;
    if (
      x.id !== y.id ||
      x.summary !== y.summary ||
      x.primary !== y.primary ||
      x.backgroundColor !== y.backgroundColor
    ) {
      return false;
    }
  }
  return true;
}

function hueAreasBoardKey(areas: HueArea[]): string {
  return areas
    .map(
      (a) =>
        `${a.id}\u001f${a.on ? "1" : "0"}\u001f${a.brightness ?? ""}\u001f${a.name}`,
    )
    .join("\n");
}

function sameJsonSnapshot(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

const SPOTIFY_PLAYING_POLL_MS = 6_000;
const SPOTIFY_IDLE_POLL_MS = 30_000;

type SpotifySearchTrack = {
  id?: string;
  name?: string;
  uri?: string;
  artists?: Array<{ name?: string }>;
  album?: { name?: string; images?: Array<{ url?: string }> };
};

type SpotifySearchAlbum = {
  id?: string;
  name?: string;
  uri?: string;
  artists?: Array<{ name?: string }>;
  images?: Array<{ url?: string }>;
};

type SpotifySearchPlaylist = {
  id?: string;
  name?: string;
  uri?: string;
  images?: Array<{ url?: string }>;
  owner?: { display_name?: string };
};
type HueThemeKey = "bright" | "relax" | "focus" | "nightlight";
type CatlinkAction = "clean_now" | "refill_litter" | "change_bag" | "reset_bin";
type CatlinkSnapshot = {
  online?: boolean;
  catName?: string;
  catWeightKg?: number;
  peeCountToday?: number;
  poopCountToday?: number;
  wasteBinFull?: boolean;
  wasteBinStatusLabel?: string;
  updatedAt?: string;
  [key: string]: unknown;
};
type PetlibroDeviceSnapshot = {
  deviceSn: string;
  name: string;
  kind: "feeder" | "fountain" | "other";
  online?: boolean;
  feeder?: {
    todayFeedingTimes?: number;
    todayFeedingQuantityPortions?: number;
    todayFeedingAmount?: number;
    todayFeedingUnit?: string;
    foodLow?: boolean;
  };
  fountain?: {
    todayDrinkMl?: number;
    todayDrinkTimes?: number;
    waterLevelPercent?: number;
  };
};
type PetlibroSnapshot = {
  devices?: PetlibroDeviceSnapshot[];
  totalFoodAmountToday?: number;
  totalFoodUnit?: string;
  totalFoodPortionsToday?: number;
  totalWaterMlToday?: number;
  totalWaterTimesToday?: number;
  updatedAt?: string;
  error?: string;
};

/**
 * Parallel widget polls used to call setState as each fetch finished, so the
 * calendar grid re-reconciled N times per board.poll. Collect widget-only
 * results here and apply once after Promise.all (React batches the sync
 * setStates into a single commit).
 */
type WidgetPollPatch = {
  areas?: HueArea[];
  hueAnyLightOn?: boolean;
  hueError?: string | null;
  hueNeedsPair?: boolean;
  catlink?: CatlinkSnapshot | null;
  catlinkTouched?: boolean;
  petlibro?: PetlibroSnapshot | null;
  petlibroTouched?: boolean;
  indoorClimate?: IndoorClimate | null;
  indoorTouched?: boolean;
  presence?: PresenceSnapshot | null;
  presenceTouched?: boolean;
};

type SpotifyRecentItem = {
  kind: "track" | "album" | "playlist";
  id: string;
  name: string;
  subtitle: string;
  imageUrl?: string;
  uri?: string;
  addedAt: number;
};

const HUE_PINNED_ORDER = ["tv", "living room", "caro", "office"] as const;
const HUE_THEME_OPTIONS: Array<{ key: HueThemeKey; label: string }> = [
  { key: "bright", label: "Bright" },
  { key: "relax", label: "Relax" },
  { key: "focus", label: "Focus" },
  { key: "nightlight", label: "Nightlight" },
];

type RightWidgetKey = BoardWidgetKey;
type SpotifyResultTab = "recent" | "featured" | "results";

type SpotifyWebPlaybackPlayer = {
  addListener: (event: string, cb: (arg: unknown) => void) => boolean;
  connect: () => Promise<boolean>;
  disconnect: () => void;
  activateElement?: () => Promise<void>;
};

type SpotifyWebPlaybackSDK = {
  Player: new (config: {
    name: string;
    getOAuthToken: (cb: (token: string) => void) => void;
    volume?: number;
  }) => SpotifyWebPlaybackPlayer;
};

declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: SpotifyWebPlaybackSDK;
  }
}

function formatMsClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

const WIDGET_TITLE_ICON = "h-8 w-8 shrink-0 sm:h-9 sm:w-9";

const HUE_BULB_PATH =
  "M9.663 17h4.673M12 3v1m6.364 1.636l-.707.707M21 12h-1M4 12H3m3.343-5.657l-.707-.707m2.828 9.9a5 5 0 117.072 0l-.548.547A3.374 3.374 0 0014 18.469V19a2 2 0 11-4 0v-.531c0-.895-.356-1.754-.988-2.386l-.548-.547z";

function HueBulbTitleIcon({ on }: { on: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className={`${WIDGET_TITLE_ICON} ${
        on
          ? "text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.55)]"
          : "text-slate-400"
      }`}
      fill={on ? "currentColor" : "none"}
      fillOpacity={on ? 0.3 : 0}
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={HUE_BULB_PATH} />
    </svg>
  );
}

function HueBrightnessSlider({
  name,
  value,
  disabled,
  onCommit,
}: {
  name: string;
  value: number;
  disabled: boolean;
  onCommit: (percent: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  return (
    <div className="mt-1.5 flex items-center gap-2">
      <input
        type="range"
        min={0}
        max={100}
        step={5}
        value={draft}
        disabled={disabled}
        aria-label={`${name} brightness`}
        className="min-w-0 flex-1 accent-amber-400 disabled:opacity-40"
        onChange={(e) => setDraft(Number(e.target.value))}
        onPointerUp={() => draft !== value && onCommit(draft)}
        onKeyUp={() => draft !== value && onCommit(draft)}
      />
      <span className="w-9 shrink-0 text-right text-xs tabular-nums text-slate-400 sm:text-sm">
        {draft}%
      </span>
    </div>
  );
}

function SpotifyAlbumTitleIcon({ coverUrl }: { coverUrl?: string }) {
  if (coverUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={coverUrl}
        alt=""
        width={36}
        height={36}
        decoding="async"
        loading="lazy"
        className={`${WIDGET_TITLE_ICON} rounded-lg object-cover shadow-sm ring-1 ring-slate-700/80`}
      />
    );
  }
  return (
    <div
      className={`${WIDGET_TITLE_ICON} flex items-center justify-center rounded-lg bg-slate-800 text-slate-500 ring-1 ring-slate-700/80`}
      aria-hidden
    >
      <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8">
        <path d="M9 18V5l12-2v13" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="6" cy="18" r="3" />
        <circle cx="18" cy="16" r="3" />
      </svg>
    </div>
  );
}

function IndoorTempTitleIcon({ tempF }: { tempF: number | null }) {
  const label =
    tempF !== null && Number.isFinite(tempF) ? `${Math.round(tempF)}°` : "—";
  return (
    <span
      className={`${WIDGET_TITLE_ICON} flex items-center justify-center rounded-lg border border-slate-700 bg-slate-950/70 text-sm font-semibold tabular-nums text-white ring-1 ring-slate-700/80 sm:text-base`}
      title={tempF !== null ? `Indoor ${Math.round(tempF)}°F` : "Indoor temperature"}
    >
      {label}
    </span>
  );
}

function ClockTimeTitleIcon({ time }: { time: string }) {
  return (
    <span
      className="flex h-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 bg-slate-950/70 px-2 text-xs font-semibold leading-none whitespace-nowrap tabular-nums text-white ring-1 ring-slate-700/80 sm:h-9 sm:px-2.5 sm:text-sm"
      title={time}
    >
      {time}
    </span>
  );
}

/**
 * Owns the clock tick (minute precision — UI shows hour:minute, not seconds)
 * so the rest of Board does not re-render on a wall-display timer.
 */
function ClockWidget({
  collapsed,
  onToggleCollapse,
  displayTimeZone,
  familyTimeZone,
  browserTimeZone,
  showTimeZoneSwitch,
  preferFamily,
  onPreferFamily,
  sunriseIso,
  sunsetIso,
  weatherTimeZone,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  displayTimeZone: string;
  familyTimeZone: string;
  browserTimeZone: string;
  showTimeZoneSwitch: boolean;
  preferFamily: boolean;
  onPreferFamily: (value: boolean) => void;
  sunriseIso?: string;
  sunsetIso?: string;
  weatherTimeZone?: string;
}) {
  const [now, setNow] = useState(() => new Date());
  const documentVisible = useDocumentVisible();
  useEffect(() => {
    if (!documentVisible) return;
    const tick = () => setNow(new Date());
    tick();
    // Align to the next minute boundary so the label flips on time.
    const msToNextMinute = 60_000 - (Date.now() % 60_000) + 50;
    let intervalId = 0;
    const timeoutId = window.setTimeout(() => {
      tick();
      intervalId = window.setInterval(tick, 60_000);
    }, msToNextMinute);
    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [documentVisible]);

  const clockDate = formatDateInZone(now, displayTimeZone);
  const clockTime = formatTimeInZone(now, displayTimeZone);
  const clockZoneLabel = shortTimeZoneName(now, displayTimeZone);
  const formatSunClock = (iso?: string) => {
    if (!iso) return "—";
    const zone = weatherTimeZone || familyTimeZone;
    const d = instantFromNaiveLocal(iso, zone);
    if (!d) return "—";
    return formatTimeInZone(d, displayTimeZone);
  };
  const clockSunrise = formatSunClock(sunriseIso);
  const clockSunset = formatSunClock(sunsetIso);

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 shadow-lg shadow-slate-950/40 sm:rounded-2xl sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {collapsed ? <ClockTimeTitleIcon time={clockTime} /> : null}
          <h2 className="truncate text-xl font-medium text-white sm:text-2xl">Clock</h2>
        </div>
        <button
          type="button"
          className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
          onClick={onToggleCollapse}
          aria-label={collapsed ? "Expand clock" : "Collapse clock"}
          title={collapsed ? "Expand clock" : "Collapse clock"}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            className="h-5 w-5"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {collapsed ? <path d="M6 15l6-6 6 6" /> : <path d="M6 9l6 6 6-6" />}
          </svg>
        </button>
      </div>
      {!collapsed ? (
        <div className="mt-3 flex flex-col gap-2">
          <div className="flex min-h-[2.75rem] flex-wrap items-end justify-between gap-x-3 gap-y-1 sm:min-h-[3rem]">
            <p className="shrink-0 text-3xl font-semibold leading-none tabular-nums text-white sm:text-4xl">
              {clockTime}
              <span className="ml-2 align-baseline text-base font-medium text-slate-400 sm:text-lg">
                {clockZoneLabel}
              </span>
            </p>
            <p className="text-right text-sm uppercase tracking-wide text-slate-300 sm:text-base">
              {clockDate}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums text-sm font-medium text-slate-200 sm:text-base">
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Sunrise">
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0 text-amber-300 sm:h-5 sm:w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 3v4M4.2 10.2l2.8 2.8M19.8 10.2l-2.8 2.8M3 17h18M8 21h8" />
                <circle cx="12" cy="14" r="4" />
              </svg>
              {clockSunrise}
            </span>
            <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title="Sunset">
              <svg
                aria-hidden
                viewBox="0 0 24 24"
                className="h-4 w-4 shrink-0 text-indigo-300 sm:h-5 sm:w-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M17 18H7M12 9V3M4.2 15.8l2.8-2.8M19.8 15.8l-2.8-2.8" />
                <path d="M6 21h12" />
              </svg>
              {clockSunset}
            </span>
          </div>
        </div>
      ) : null}
      {showTimeZoneSwitch ? (
        <div className="mt-3 flex flex-col gap-2">
          <TimeZoneSwitch
            compact
            preferFamily={preferFamily}
            onPreferFamily={onPreferFamily}
            browserTimeZone={browserTimeZone}
            familyTimeZone={familyTimeZone}
            now={now}
          />
          {!collapsed ? (
            <p className="text-xs text-slate-400 sm:text-sm">
              {preferFamily
                ? `My time is ${formatTimeInZone(now, browserTimeZone)} ${shortTimeZoneName(now, browserTimeZone)}.`
                : `Pacific is ${formatTimeInZone(now, familyTimeZone)} ${shortTimeZoneName(now, familyTimeZone)}.`}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/**
 * Owns the minute weather clock (night icon + day-parts) so Board does not
 * re-render the calendar megatree every 60s for sunrise/sunset flips.
 */
function WeatherWidget({
  collapsed,
  onToggleCollapse,
  onRefresh,
  statusReady,
  configured,
  current,
  todayForecast,
  hourlyNext18,
  sunByDate,
  weatherTimeZone,
}: {
  collapsed: boolean;
  onToggleCollapse: () => void;
  onRefresh: () => void;
  /** False while /api/auth/status has not resolved (and no session cache). */
  statusReady: boolean;
  configured: boolean;
  current:
    | {
        temperatureF?: number;
        humidity?: number;
        code?: number;
        windMph?: number;
      }
    | undefined;
  todayForecast: DailyForecast | undefined;
  hourlyNext18: WeatherHourlyPoint[] | undefined;
  sunByDate: Record<string, SunTimes> | undefined;
  weatherTimeZone?: string;
}) {
  const [now, setNow] = useState(() => new Date());
  const documentVisible = useDocumentVisible();
  useEffect(() => {
    if (!documentVisible) return;
    const tick = () => setNow(new Date());
    tick();
    const msToNextMinute = 60_000 - (Date.now() % 60_000) + 50;
    let intervalId = 0;
    const timeoutId = window.setTimeout(() => {
      tick();
      intervalId = window.setInterval(tick, 60_000);
    }, msToNextMinute);
    return () => {
      window.clearTimeout(timeoutId);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [documentVisible]);

  const weatherIconIsNight = useMemo(
    () => isNightForWeatherIcon(now, sunByDate, weatherTimeZone),
    [now, sunByDate, weatherTimeZone],
  );
  const weatherDayParts = useMemo(
    () => summarizeWeatherDayParts(hourlyNext18, now, 3, weatherTimeZone),
    [hourlyNext18, now, weatherTimeZone],
  );

  return (
    <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 shadow-lg shadow-slate-950/40 sm:rounded-2xl sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2.5">
          {collapsed ? (
            current ? (
              <WeatherIcon
                code={Number(current.code ?? 0)}
                isNight={weatherIconIsNight}
                className={`${WIDGET_TITLE_ICON} text-sky-300`}
              />
            ) : (
              <div
                className={`${WIDGET_TITLE_ICON} rounded-lg border border-slate-700/80 bg-slate-950/50`}
                aria-hidden
              />
            )
          ) : null}
          <h2 className="truncate text-xl font-medium text-white sm:text-2xl">
            Weather
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-3">
          <button
            type="button"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
            onClick={onRefresh}
            aria-label="Refresh weather"
            title="Refresh weather"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
          </button>
          <button
            type="button"
            className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand weather" : "Collapse weather"}
            title={collapsed ? "Expand weather" : "Collapse weather"}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              {collapsed ? (
                <path d="M6 15l6-6 6 6" />
              ) : (
                <path d="M6 9l6 6 6-6" />
              )}
            </svg>
          </button>
        </div>
      </div>
      {collapsed || !statusReady ? null : !configured ? (
        <p className="mt-3 text-base text-slate-400 sm:text-lg">
          Weather isn&apos;t set up on this server yet.
        </p>
      ) : current ? (
        <div className="mt-2 space-y-2">
          <div className="flex items-center gap-3">
            <p className="text-4xl font-semibold leading-none tabular-nums text-white sm:text-5xl">
              {Math.round(current.temperatureF ?? 0)}°
            </p>
            <WeatherIcon
              code={Number(current.code ?? 0)}
              isNight={weatherIconIsNight}
              className="h-9 w-9 shrink-0 text-sky-200 sm:h-10 sm:w-10"
            />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-base font-medium text-slate-100 sm:text-lg">
                {wmoLabel(Number(current.code ?? 0))}
              </p>
              {todayForecast &&
              typeof todayForecast.minF === "number" &&
              typeof todayForecast.maxF === "number" ? (
                <p className="truncate text-sm tabular-nums text-slate-300 sm:text-base">
                  <span className="font-semibold text-white">
                    {Math.round(todayForecast.maxF)}°
                  </span>
                  <span className="text-slate-500"> / </span>
                  <span>{Math.round(todayForecast.minF)}°</span>
                  {typeof todayForecast.precipChance === "number" &&
                  todayForecast.precipChance >= 20 ? (
                    <span className="ml-2 text-sky-300">
                      {todayForecast.precipChance}% rain
                    </span>
                  ) : null}
                </p>
              ) : null}
            </div>
          </div>
          {weatherDayParts.length > 0 ? (
            <WeatherDayParts parts={weatherDayParts} />
          ) : null}
          <p className="truncate text-xs tabular-nums text-slate-400 sm:text-sm">
            Humidity {Math.round(current.humidity ?? 0)}% · Wind{" "}
            {Math.round(current.windMph ?? 0)} mph
          </p>
        </div>
      ) : (
        <p className="mt-3 text-base text-slate-400 sm:text-lg">
          Loading weather…
        </p>
      )}
    </section>
  );
}

/**
 * Owns the 500ms Spotify progress tick + seek-draft so Board does not re-render
 * twice a second while music plays (or on every scrub).
 */
function SpotifyProgressSeek({
  isPlaying,
  progressMs,
  durationMs,
  trackKey,
  onSeek,
}: {
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  trackKey: string;
  onSeek: (positionMs: number) => void | Promise<void>;
}) {
  return (
    <SpotifyProgressSeekInner
      key={trackKey}
      isPlaying={isPlaying}
      progressMs={progressMs}
      durationMs={durationMs}
      onSeek={onSeek}
    />
  );
}

function SpotifyProgressSeekInner({
  isPlaying,
  progressMs,
  durationMs,
  onSeek,
}: {
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  onSeek: (positionMs: number) => void | Promise<void>;
}) {
  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const [anchorMs, setAnchorMs] = useState(() => Math.max(0, progressMs));
  const [anchorAtMs, setAnchorAtMs] = useState(() => Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());

  const documentVisible = useDocumentVisible();

  useEffect(() => {
    if (seekDraft !== null) return;
    const now = Date.now();
    queueMicrotask(() => {
      setAnchorMs(Math.max(0, Number(progressMs) || 0));
      setAnchorAtMs(now);
      setNowMs(now);
    });
  }, [progressMs, isPlaying, seekDraft]);

  useEffect(() => {
    if (!isPlaying || seekDraft !== null || !documentVisible) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [isPlaying, seekDraft, anchorAtMs, documentVisible]);

  const displayMs = Math.max(
    0,
    Math.min(
      durationMs || Number.MAX_SAFE_INTEGER,
      seekDraft !== null
        ? Number(seekDraft)
        : isPlaying
          ? anchorMs + (nowMs - anchorAtMs)
          : Number(progressMs) || anchorMs,
    ),
  );

  return (
    <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400 sm:text-xs">
      <span className="w-10 shrink-0 text-right tabular-nums">
        {formatMsClock(displayMs)}
      </span>
      <input
        type="range"
        min={0}
        max={durationMs}
        step={1000}
        value={displayMs}
        className="min-w-0 flex-1 accent-sky-500"
        onChange={(e) => setSeekDraft(Number(e.currentTarget.value))}
        onMouseUp={() => {
          if (seekDraft === null) return;
          const clamped = Math.max(
            0,
            Math.min(durationMs, Math.round(seekDraft)),
          );
          void onSeek(clamped);
          setSeekDraft(null);
        }}
        onTouchEnd={() => {
          if (seekDraft === null) return;
          const clamped = Math.max(
            0,
            Math.min(durationMs, Math.round(seekDraft)),
          );
          void onSeek(clamped);
          setSeekDraft(null);
        }}
      />
      <span className="w-10 shrink-0 tabular-nums">{formatMsClock(durationMs)}</span>
    </div>
  );
}

/**
 * Local keystroke state; notifies parent on a debounce so Board (calendar, widgets)
 * does not re-render on every character. Enter/blur flush immediately.
 */
const DebouncedTextInput = forwardRef<
  HTMLInputElement,
  {
    value: string;
    onDebouncedChange: (value: string) => void;
    debounceMs?: number;
    onEnter?: (value: string) => void;
  } & Omit<ComponentProps<"input">, "value" | "onChange">
>(function DebouncedTextInput(
  { value, onDebouncedChange, debounceMs = 200, onEnter, ...props },
  ref,
) {
  const [local, setLocal] = useState(value);
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setLocal(value);
  }

  useEffect(() => {
    if (local === value) return;
    const id = window.setTimeout(() => onDebouncedChange(local), debounceMs);
    return () => window.clearTimeout(id);
  }, [local, value, onDebouncedChange, debounceMs]);

  return (
    <input
      {...props}
      ref={ref}
      value={local}
      onChange={(e) => setLocal(e.target.value)}
      onBlur={(e) => {
        if (local !== value) onDebouncedChange(local);
        props.onBlur?.(e);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          onDebouncedChange(local);
          onEnter?.(local);
        }
        props.onKeyDown?.(e);
      }}
    />
  );
});

/**
 * Uncontrolled title field: keystrokes stay local; parent reads via ref on submit.
 */
function IsolatedDefaultTextInput({
  resetKey,
  initialValue,
  inputRef,
  ...props
}: {
  resetKey: string | number;
  initialValue: string;
  inputRef?: Ref<HTMLInputElement>;
} & Omit<ComponentProps<"input">, "value" | "defaultValue" | "onChange">) {
  return (
    <input
      key={resetKey}
      ref={inputRef}
      defaultValue={initialValue}
      {...props}
    />
  );
}

function toInputValue(isoOrDate: string, timeZone: string): string {
  return datetimeLocalInZone(isoOrDate, timeZone);
}

function initialNewEventRange(timeZone: string, forDay?: Date) {
  const todayKey = dateKeyInTimeZone(new Date(), timeZone);
  const dayKey = forDay ? dateKeyInTimeZone(forDay, timeZone) : todayKey;
  if (dayKey === todayKey) {
    const s = new Date();
    s.setMinutes(Math.ceil(s.getMinutes() / 15) * 15, 0, 0);
    const e = new Date(s.getTime() + 60 * 60 * 1000);
    return {
      start: toInputValue(s.toISOString(), timeZone),
      end: toInputValue(e.toISOString(), timeZone),
    };
  }
  return {
    start: datetimeLocalForDateKey(dayKey, 9, 0),
    end: datetimeLocalForDateKey(dayKey, 10, 0),
  };
}

function EventFormTimeZoneBar({
  displayTz,
}: {
  displayTz: ReturnType<typeof useDisplayTimeZone>;
}) {
  const now = new Date();
  const zoneLabel = shortTimeZoneName(now, displayTz.displayTimeZone);
  return (
    <div className="space-y-2">
      <p className="text-sm text-slate-400">Times are {zoneLabel}</p>
      {displayTz.showTimeZoneSwitch ? (
        <>
          <TimeZoneSwitch
            compact
            preferFamily={displayTz.preferFamily}
            onPreferFamily={displayTz.setPreferFamily}
            browserTimeZone={displayTz.browserTimeZone}
            familyTimeZone={displayTz.familyTimeZone}
            now={now}
          />
          <p className="text-xs text-slate-500">
            {displayTz.preferFamily
              ? `My time is ${formatTimeInZone(now, displayTz.browserTimeZone)} ${shortTimeZoneName(now, displayTz.browserTimeZone)}.`
              : `Pacific is ${formatTimeInZone(now, displayTz.familyTimeZone)} ${shortTimeZoneName(now, displayTz.familyTimeZone)}.`}
          </p>
        </>
      ) : null}
    </div>
  );
}

/** Google Calendar all-day `end.date` is exclusive; form uses inclusive last day. */
const DATE_KEY_RE = /^\d{4}-\d{2}-\d{2}$/;

function inclusiveLastDayFromGoogleAllDayEnd(exclusiveEndDate: string): string {
  return dateKeyLocal(addDays(parseLocalDateKey(exclusiveEndDate), -1));
}

function formatDateKeyLong(key: string): string {
  if (!DATE_KEY_RE.test(key)) return key;
  return parseLocalDateKey(key).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function formatTimedRange(
  startIso: string,
  endIso: string,
  timeZone: string,
): string {
  const s = new Date(startIso);
  const e = new Date(endIso);
  if (Number.isNaN(s.getTime()) || Number.isNaN(e.getTime())) return "Time unavailable";
  const sameDay = dateKeyInTimeZone(s, timeZone) === dateKeyInTimeZone(e, timeZone);
  const dayOpts: Intl.DateTimeFormatOptions = {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  };
  if (sameDay) {
    return `${formatDateInZone(s, timeZone, dayOpts)} · ${formatTimeInZone(s, timeZone)} – ${formatTimeInZone(e, timeZone)}`;
  }
  return `${formatDateInZone(s, timeZone, dayOpts)} ${formatTimeInZone(s, timeZone)} – ${formatDateInZone(e, timeZone, dayOpts)} ${formatTimeInZone(e, timeZone)}`;
}

function eventWhenLabel(
  ev: CalendarEvent,
  timeZone: string,
): { allDay: boolean; text: string } {
  if (ev.start?.date) {
    const startKey = ev.start.date;
    const exclusiveEnd =
      ev.end?.date ?? dateKeyLocal(addDays(parseLocalDateKey(startKey), 1));
    const last = inclusiveLastDayFromGoogleAllDayEnd(exclusiveEnd);
    if (startKey === last) {
      return { allDay: true, text: formatDateKeyLong(startKey) };
    }
    return {
      allDay: true,
      text: `${formatDateKeyLong(startKey)} – ${formatDateKeyLong(last)}`,
    };
  }
  const s = ev.start?.dateTime;
  const e = ev.end?.dateTime;
  if (!s || !e) return { allDay: false, text: "Time unavailable" };
  return { allDay: false, text: formatTimedRange(s, e, timeZone) };
}

type EventDayWeatherRow = {
  date: string;
  code: number;
  maxF: number;
  minF: number;
  label: string;
};

type EventPlaceWeatherRange = {
  place: string;
  days: EventDayWeatherRow[];
};

type LocationWeatherCache = {
  place: string;
  byDate: Record<string, EventDayWeatherRow>;
};

function eventMeetUrl(ev: CalendarEvent): string | null {
  if (ev.hangoutLink) return ev.hangoutLink;
  const entries = ev.conferenceData?.entryPoints ?? [];
  const video = entries.find((p) => p.entryPointType === "video" && p.uri);
  if (video?.uri) return video.uri;
  const any = entries.find((p) => p.uri);
  return any?.uri ?? null;
}


/** Prefer a calendar named "Berkeley" when picking a default from the list. */
function pickDefaultCalendarId(options: CalendarOption[]): string {
  if (options.length === 0) return "primary";
  const berkeley = options.find(
    (c) => c.summary.trim().toLowerCase() === "berkeley",
  );
  if (berkeley) return berkeley.id;
  return (
    options.find((c) => c.primary)?.id ??
    options.find((c) => c.selected)?.id ??
    options[0]!.id
  );
}

const SESSION_EXPLICIT_CALENDAR = "familyboard_explicit_calendar";
const SPOTIFY_KNOWN_DEVICES_KEY = "familyboard_spotify_known_devices";
const SPOTIFY_RECENT_ITEMS_KEY = "familyboard_spotify_recent_items";
const CALENDAR_VIEW_KEY = "familyboard_calendar_view";
const SPOTIFY_VOLUME_STEP = 5;

function mergeSpotifyDevices(
  primary: SpotifyDevice[],
  secondary: SpotifyDevice[],
): SpotifyDevice[] {
  const byName = new Map<string, SpotifyDevice>();
  const byId = new Map<string, SpotifyDevice>();
  for (const d of [...primary, ...secondary]) {
    const id = (d.id ?? "").trim();
    const name = (d.name ?? "").trim().toLowerCase();
    if (name) {
      const existing = byName.get(name);
      if (!existing || (!existing.is_active && Boolean(d.is_active))) {
        byName.set(name, d);
      }
      continue;
    }
    if (id && !byId.has(id)) {
      byId.set(id, d);
    }
  }
  return [...byName.values(), ...byId.values()];
}

function markCalendarExplicitlyChosen() {
  try {
    sessionStorage.setItem(SESSION_EXPLICIT_CALENDAR, "1");
  } catch {
    /* ignore */
  }
}

function userChoseCalendarExplicitly(): boolean {
  try {
    return sessionStorage.getItem(SESSION_EXPLICIT_CALENDAR) === "1";
  } catch {
    return false;
  }
}

function clearCalendarExplicitChoice() {
  try {
    sessionStorage.removeItem(SESSION_EXPLICIT_CALENDAR);
  } catch {
    /* ignore */
  }
}

/**
 * Desktop Calendar ↔ Widgets-only switch.
 * Copy names the destination (where the click takes you), matching phone
 * Calendar / Home language instead of "expand/collapse".
 */
function WidgetsExpandToggle({
  expanded,
  onToggle,
  className = "",
  variant = "compact",
}: {
  expanded: boolean;
  onToggle: () => void;
  className?: string;
  /** `rail` = tall labeled divider control; `compact` = nav chip. */
  variant?: "rail" | "compact";
}) {
  const destination = expanded ? "Calendar" : "Widgets";
  const ariaLabel = expanded ? "Back to calendar" : "Show widgets only";
  const title = expanded
    ? "Back to calendar"
    : "Widgets only — full catalog";

  const chevron = (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-4 w-4 shrink-0"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {expanded ? (
        <path d="M15 6l-6 6 6 6" />
      ) : (
        <path d="M9 6l6 6-6 6" />
      )}
    </svg>
  );

  if (variant === "rail") {
    return (
      <button
        type="button"
        className={`group relative flex h-[7.25rem] w-9 flex-col items-center justify-center gap-2.5 rounded-2xl border border-slate-700/90 bg-slate-900/95 text-slate-300 shadow-md shadow-black/25 transition-[border-color,background-color,color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-sky-500/70 hover:bg-slate-800 hover:text-white hover:shadow-lg hover:shadow-sky-950/30 active:translate-y-0 active:scale-[0.98] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${className}`}
        onClick={onToggle}
        aria-pressed={expanded}
        aria-label={ariaLabel}
        title={title}
      >
        <span
          className={`transition-transform duration-200 ${
            expanded
              ? "group-hover:-translate-x-0.5"
              : "group-hover:translate-x-0.5"
          }`}
        >
          {chevron}
        </span>
        <span
          className="select-none text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-slate-400 transition-colors group-hover:text-sky-200"
          style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
        >
          {destination}
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      className={`inline-flex items-center justify-center gap-1 rounded-full border border-slate-700 bg-slate-900/90 px-2.5 text-sm font-medium text-slate-200 transition-[border-color,background-color,color] duration-150 hover:border-sky-500/60 hover:bg-slate-800 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 ${className}`}
      onClick={onToggle}
      aria-pressed={expanded}
      aria-label={ariaLabel}
      title={title}
    >
      {chevron}
      <span className="pr-0.5">{destination}</span>
    </button>
  );
}

export const Board = memo(function Board({
  navActionsSlot,
  mobilePane = "calendar",
  visible = true,
  onClipToChat,
}: {
  /** Right side of the app top row; the widgets page puts its controls here. */
  navActionsSlot?: HTMLElement | null;
  /** On phones (< md), switches between full-screen Calendar and Home widgets. */
  mobilePane?: BoardMobilePane;
  /**
   * When false (AI tab / Settings), park the widget tree: keep React state, skip
   * DOM + polls so Board↔AI switches (desktop or phone) are not reconciling ~5k nodes.
   */
  visible?: boolean;
  /** Clip calendar / Indoor presence-heat rules into the AI composer (AppShell opens Ask / AI chat). */
  onClipToChat?: (attachment: ChatAttachment) => void;
} = {}) {
  const search = useSearchParams();
  const [mobileCalendarView, setMobileCalendarView] = useState<"agenda" | "grid">(
    "agenda",
  );
  // Live poll status; sessionStorage soft-cache fills the gap on remount
  // (useSyncExternalStore is SSR-safe — server snapshot stays null).
  const [liveStatus, setLiveStatus] = useState<Status | null>(null);
  const cachedStatus = useSyncExternalStore(
    subscribeAuthStatusCache,
    readCachedAuthStatus,
    getAuthStatusCacheServerSnapshot,
  );
  const status = liveStatus ?? cachedStatus;
  /** True while a Board poll is in flight (drives Oneko loading cue). */
  const [boardPollBusy, setBoardPollBusy] = useState(true);
  const boardPollGenRef = useRef(0);
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [todayEvents, setTodayEvents] = useState<CalendarEvent[]>([]);
  const [areas, setAreas] = useState<HueArea[]>([]);
  const [hueAnyLightOn, setHueAnyLightOn] = useState(false);
  const [hueError, setHueError] = useState<string | null>(null);
  const [hueNeedsPair, setHueNeedsPair] = useState(false);
  const [weather, setWeather] = useState<Record<string, unknown> | null>(null);
  const [catlink, setCatlink] = useState<CatlinkSnapshot | null>(null);
  const [catlinkLinkPhone, setCatlinkLinkPhone] = useState("");
  const [catlinkLinkPassword, setCatlinkLinkPassword] = useState("");
  const [petlibro, setPetlibro] = useState<PetlibroSnapshot | null>(null);
  const [petlibroLinkEmail, setPetlibroLinkEmail] = useState("");
  const [petlibroLinkPassword, setPetlibroLinkPassword] = useState("");
  const [indoorClimate, setIndoorClimate] = useState<IndoorClimate | null>(null);
  const [presence, setPresence] = useState<PresenceSnapshot | null>(null);
  const [spotifyPlayback, setSpotifyPlayback] = useState<SpotifyPlayback | null>(
    null,
  );
  const [spotifyDevices, setSpotifyDevices] = useState<SpotifyDevice[]>([]);
  const [spotifyKnownDevices, setSpotifyKnownDevices] = useState<SpotifyDevice[]>(() => {
    try {
      if (typeof window === "undefined") return [];
      const raw = localStorage.getItem(SPOTIFY_KNOWN_DEVICES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as SpotifyDevice[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [spotifyVolumePending, setSpotifyVolumePending] = useState<number | null>(null);
  const [spotifyQuery, setSpotifyQuery] = useState("");
  const [spotifySearching, setSpotifySearching] = useState(false);
  const [spotifySearchResults, setSpotifySearchResults] = useState<{
    tracks: SpotifySearchTrack[];
    albums: SpotifySearchAlbum[];
    playlists: SpotifySearchPlaylist[];
  }>({ tracks: [], albums: [], playlists: [] });
  const [spotifyResultTab, setSpotifyResultTab] = useState<SpotifyResultTab>("recent");
  const [spotifyRecentItems, setSpotifyRecentItems] = useState<SpotifyRecentItem[]>(() => {
    try {
      if (typeof window === "undefined") return [];
      const raw = localStorage.getItem(SPOTIFY_RECENT_ITEMS_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw) as SpotifyRecentItem[];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [spotifyRecentSource, setSpotifyRecentSource] = useState<"local" | "account">("local");
  const [spotifyRecentError, setSpotifyRecentError] = useState<string | null>(null);
  const [spotifyFeaturedPlaylists, setSpotifyFeaturedPlaylists] = useState<SpotifySearchPlaylist[]>(
    [],
  );
  const [spotifyFeaturedLoading, setSpotifyFeaturedLoading] = useState(false);
  const [spotifyFeaturedError, setSpotifyFeaturedError] = useState<string | null>(null);
  const [spotifyPickOpen, setSpotifyPickOpen] = useState(false);
  const spotifyPickInputRef = useRef<HTMLInputElement | null>(null);
  const spotifySearchSeq = useRef(0);
  const [spotifySdkReady, setSpotifySdkReady] = useState(false);
  const [spotifySdkDeviceId, setSpotifySdkDeviceId] = useState<string | null>(null);
  const [spotifySelectedDeviceId, setSpotifySelectedDeviceId] = useState<string>("");
  const [spotifyNotice, setSpotifyNotice] = useState<string | null>(null);
  const spotifyPlayerRef = useRef<SpotifyWebPlaybackPlayer | null>(null);
  /** Last successful `/me/player` poll; used to keep a fresh now-playing snapshot if Spotify drops. */
  const spotifyPlaybackFetchedAtRef = useRef<number | null>(null);
  /** Last active Connect device id from `/me/player` polls; used to refresh device list when output moves. */
  const spotifyPollDeviceIdRef = useRef<string | null | undefined>(undefined);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const newSummaryRef = useRef<HTMLInputElement | null>(null);
  const [newSummaryKey, setNewSummaryKey] = useState(0);
  const editSummaryRef = useRef<HTMLInputElement | null>(null);
  const [editSummaryKey, setEditSummaryKey] = useState(0);
  const [editSummaryInitial, setEditSummaryInitial] = useState("");
  const [newTimes, setNewTimes] = useState(() =>
    initialNewEventRange(FAMILY_TIME_ZONE),
  );
  const [newAllDay, setNewAllDay] = useState(false);
  const [newRepeat, setNewRepeat] = useState<BoardRepeat>("none");
  const [newInterval, setNewInterval] = useState(1);
  const [newByDay, setNewByDay] = useState<WeekdayCode[]>([]);
  const [newUntil, setNewUntil] = useState("");
  const [newEventOpen, setNewEventOpen] = useState(false);

  const [editOpen, setEditOpen] = useState<CalendarEvent | null>(null);
  /** Clicking an event opens details first; Edit switches to the form. */
  const [eventModalMode, setEventModalMode] = useState<"view" | "edit">("view");
  const [editAllDay, setEditAllDay] = useState(false);
  const [editStart, setEditStart] = useState("");
  const [editEnd, setEditEnd] = useState("");
  const [eventPlaceWeather, setEventPlaceWeather] = useState<{
    key: string;
    data: EventPlaceWeatherRange | null;
    status: "loading" | "ready" | "error";
  } | null>(null);
  /** Location string → day forecasts for chips in the visible range. */
  const [locationWeatherByQuery, setLocationWeatherByQuery] = useState<
    Record<string, LocationWeatherCache>
  >({});

  const boardSettings = useBoardSettings({ enabled: visible });
  const displayTz = useDisplayTimeZone();
  const formDisplayTzRef = useRef(displayTz.displayTimeZone);
  const documentVisible = useDocumentVisible();
  /** Board polls only while this tab/tree is active and the screen is visible. */
  const pollsActive = visible && documentVisible;

  useEffect(() => {
    const prev = formDisplayTzRef.current;
    const next = displayTz.displayTimeZone;
    if (prev === next) return;
    formDisplayTzRef.current = next;
    if (newEventOpen && !newAllDay) {
      setNewTimes((t) => ({
        start: remapDatetimeLocalZone(t.start, prev, next),
        end: remapDatetimeLocalZone(t.end, prev, next),
      }));
    }
    if (editOpen && eventModalMode === "edit" && !editAllDay) {
      setEditStart((s) => remapDatetimeLocalZone(s, prev, next));
      setEditEnd((s) => remapDatetimeLocalZone(s, prev, next));
    }
  }, [
    displayTz.displayTimeZone,
    newEventOpen,
    newAllDay,
    editOpen,
    eventModalMode,
    editAllDay,
  ]);

  const [rangeKeys, setRangeKeys] = useState<CalendarRangeKeys>(() =>
    defaultCalendarRangeKeys(DEFAULT_HOME_CALENDAR_WEEKS),
  );
  const calendarScrollRef = useRef<HTMLDivElement>(null);
  const calendarAgendaScrollRef = useRef<HTMLDivElement>(null);
  const widgetsScrollRef = useRef<HTMLDivElement>(null);
  /** True while any board column is scrolling/dragging — defer poll setState. */
  const scrollBusyRef = useRef(false);
  const scrollBusyCountRef = useRef(0);
  const onScrollBusyChange = useCallback((busy: boolean) => {
    scrollBusyCountRef.current = Math.max(
      0,
      scrollBusyCountRef.current + (busy ? 1 : -1),
    );
    scrollBusyRef.current = scrollBusyCountRef.current > 0;
  }, []);
  useScrollClickGuard(widgetsScrollRef, { onBusyChange: onScrollBusyChange });
  useScrollClickGuard(calendarScrollRef, {
    onBusyChange: onScrollBusyChange,
    enabled: Boolean(status?.googleLinked),
  });
  const fetchIso = useMemo(
    () => rangeKeysToIso(rangeKeys, displayTz.displayTimeZone),
    [rangeKeys, displayTz.displayTimeZone],
  );
  const weekStarts = useMemo(() => {
    const a = startOfDay(parseLocalDateKey(rangeKeys.fromKey));
    const b = startOfDay(parseLocalDateKey(rangeKeys.toInclusiveKey));
    return enumerateWeekStarts(a, b);
  }, [rangeKeys.fromKey, rangeKeys.toInclusiveKey]);

  useEffect(() => {
    function syncCurrentWeekHomeRange() {
      setRangeKeys((prev) => {
        if (!isDefaultWeeksRange(prev, DEFAULT_HOME_CALENDAR_WEEKS)) return prev;
        const next = defaultCalendarRangeKeys(
          DEFAULT_HOME_CALENDAR_WEEKS,
          displayTz.displayTimeZone,
        );
        if (
          prev.fromKey === next.fromKey &&
          prev.toInclusiveKey === next.toInclusiveKey
        ) {
          return prev;
        }
        return next;
      });
    }
    function onVisible() {
      if (document.visibilityState === "visible") syncCurrentWeekHomeRange();
    }
    if (!pollsActive) return;
    syncCurrentWeekHomeRange();
    const id = window.setInterval(syncCurrentWeekHomeRange, 60_000);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [displayTz.displayTimeZone, pollsActive]);

  useEffect(() => {
    calendarScrollRef.current?.scrollTo({ top: 0 });
    calendarAgendaScrollRef.current?.scrollTo({ top: 0 });
  }, [rangeKeys.fromKey]);

  const [calendarView, setCalendarView] = useState<"grid" | "agenda">(() => {
    try {
      if (typeof window === "undefined") return "grid";
      return localStorage.getItem(CALENDAR_VIEW_KEY) === "agenda" ? "agenda" : "grid";
    } catch {
      return "grid";
    }
  });
  /** Day to select in Agenda after tapping grid / Today overflow. */
  const [agendaFocusDayKey, setAgendaFocusDayKey] = useState<string | null>(
    null,
  );
  function chooseCalendarView(v: "grid" | "agenda") {
    setCalendarView(v);
    try {
      localStorage.setItem(CALENDAR_VIEW_KEY, v);
    } catch {
      /* ignore */
    }
    calendarScrollRef.current?.scrollTo({ top: 0 });
    calendarAgendaScrollRef.current?.scrollTo({ top: 0 });
  }
  const openAgendaForDay = useCallback((dayKey: string) => {
    setAgendaFocusDayKey(dayKey);
    const phone =
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 767px)").matches;
    if (phone) {
      setMobileCalendarView("agenda");
      return;
    }
    setCalendarView("agenda");
    try {
      localStorage.setItem(CALENDAR_VIEW_KEY, "agenda");
    } catch {
      /* ignore */
    }
    calendarScrollRef.current?.scrollTo({ top: 0 });
    calendarAgendaScrollRef.current?.scrollTo({ top: 0 });
  }, []);

  const [calendars, setCalendars] = useState<CalendarOption[]>([]);
  const [selectedCalendarId, setSelectedCalendarId] = useState("primary");

  /**
   * Calendar "today" key only — updates at most once per local day so the
   * dense grid is not forced to re-reconcile on a minute clock. Weather's
   * night/day-parts clock lives inside WeatherWidget.
   */
  const [todayDateKey, setTodayDateKey] = useState(() =>
    dateKeyInTimeZone(new Date(), displayTz.displayTimeZone),
  );
  const [showOtherHueAreas, setShowOtherHueAreas] = useState(false);
  const [hueThemeByArea, setHueThemeByArea] = useState<Record<string, HueThemeKey>>({});
  const [collapsedWidgets, setCollapsedWidgets] = useState<
    Record<RightWidgetKey, boolean>
  >({
    clock: false,
    weather: false,
    presence: false,
    catlink: false,
    petlibro: false,
    nest: false,
    hue: false,
    spotify: false,
  });
  const nightModeEnabled = boardSettings.settings?.nightMode ?? true;
  const nightWindow = useMemo(
    () =>
      nightWindowFromSettings(
        boardSettings.settings ?? {
          nightStartRule: "later",
          nightStartTime: "22:00",
          nightEndRule: "earlier",
          nightEndTime: "07:00",
        },
      ),
    [boardSettings.settings],
  );
  const [widgetLayout, setWidgetLayout] = useState<BoardWidgetLayout>(() =>
    defaultBoardWidgetLayout(),
  );
  const [widgetArrangeMode, setWidgetArrangeMode] = useState(false);
  const [widgetsExpanded, setWidgetsExpanded] = useState(
    () => search.get("expandWidgets") === "1",
  );

  const sunriseToday =
    typeof weather?.sunriseToday === "string" ? weather.sunriseToday : undefined;
  const sunsetToday =
    typeof weather?.sunsetToday === "string" ? weather.sunsetToday : undefined;
  const weatherTimeZone =
    typeof weather?.timezone === "string" && weather.timezone !== "auto"
      ? weather.timezone
      : FAMILY_TIME_ZONE;

  const [nightGreyscale, setNightGreyscale] = useState(false);
  useEffect(() => {
    function tickNight() {
      if (!nightModeEnabled) {
        setNightGreyscale(false);
        return;
      }
      const now = new Date();
      const key = forecastDateKey(now, weatherTimeZone);
      const byDate = weather?.sunByDate as Record<string, SunTimes> | undefined;
      const sun = byDate?.[key];
      setNightGreyscale(
        isNightGreyscaleActive(
          now,
          sun?.sunrise ?? sunriseToday,
          sun?.sunset ?? sunsetToday,
          nightWindow,
          weatherTimeZone,
        ),
      );
    }
    if (!pollsActive) return;
    tickNight();
    const nid = window.setInterval(tickNight, 60_000);
    function onVisible() {
      if (document.visibilityState === "visible") tickNight();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(nid);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [
    nightModeEnabled,
    nightWindow,
    sunriseToday,
    sunsetToday,
    weather,
    weatherTimeZone,
    pollsActive,
  ]);

  useEffect(() => {
    if (!pollsActive) return;
    const syncTodayKey = () => {
      const next = dateKeyInTimeZone(new Date(), displayTz.displayTimeZone);
      setTodayDateKey((prev) => (prev === next ? prev : next));
    };
    syncTodayKey();
    const id = window.setInterval(syncTodayKey, 60_000);
    function onVisible() {
      if (document.visibilityState === "visible") syncTodayKey();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [pollsActive, displayTz.displayTimeZone]);

  function toggleWidgetCollapse(key: RightWidgetKey) {
    setCollapsedWidgets((prev) => {
      const nextCollapsed = !prev[key];
      trackUx("widget.collapse", { widget: key, collapsed: nextCollapsed });
      return { ...prev, [key]: nextCollapsed };
    });
  }

  // Widget / calendar mutations set a busy key — log scrubbed action names only.
  useEffect(() => {
    if (!busy) return;
    trackUx("widget.action", { action: sanitizeUxActionKey(busy) });
  }, [busy]);

  const widgetEnabledRef = useRef(widgetLayout.enabled);
  const widgetsExpandedRef = useRef(widgetsExpanded);
  const fetchBoardRef = useRef<(signal?: AbortSignal) => Promise<void>>(
    async () => {},
  );
  const snapshotWriteReadyRef = useRef(false);
  useClientLayoutEffect(() => {
    const auth = status ?? readCachedAuthStatus();
    const cached = readBoardSnapshotCache(
      boardSnapshotScope(auth?.signedInGoogle?.email),
    );
    snapshotWriteReadyRef.current = true;
    if (!cached) return;

    if (cached.widgetLayout) {
      const nextLayout = normalizeBoardWidgetLayout(cached.widgetLayout);
      widgetEnabledRef.current = nextLayout.enabled;
      setWidgetLayout(nextLayout);
    }
    if (cached.selectedCalendarId) {
      setSelectedCalendarId(cached.selectedCalendarId);
    }
    if (Array.isArray(cached.calendars)) {
      setCalendars(cached.calendars as CalendarOption[]);
    }
    if (
      calendarSnapshotMatches(
        cached,
        rangeKeys.fromKey,
        rangeKeys.toInclusiveKey,
        cached.selectedCalendarId,
      )
    ) {
      if (Array.isArray(cached.events)) {
        setEvents(cached.events as CalendarEvent[]);
      }
      if (Array.isArray(cached.todayEvents)) {
        setTodayEvents(cached.todayEvents as CalendarEvent[]);
      }
    }
    if (cached.weather && typeof cached.weather === "object") {
      setWeather(cached.weather);
    }
    if (Array.isArray(cached.areas)) {
      setAreas(cached.areas as HueArea[]);
    }
    if (typeof cached.hueAnyLightOn === "boolean") {
      setHueAnyLightOn(cached.hueAnyLightOn);
    }
    if (cached.hueError === null || typeof cached.hueError === "string") {
      setHueError(cached.hueError ?? null);
    }
    if (typeof cached.hueNeedsPair === "boolean") {
      setHueNeedsPair(cached.hueNeedsPair);
    }
    if (cached.catlink && typeof cached.catlink === "object") {
      setCatlink(cached.catlink as CatlinkSnapshot);
    }
    if (cached.petlibro && typeof cached.petlibro === "object") {
      setPetlibro(cached.petlibro as PetlibroSnapshot);
    }
    if (cached.indoorClimate && typeof cached.indoorClimate === "object") {
      setIndoorClimate(cached.indoorClimate as IndoorClimate);
    }
    if (cached.presence && typeof cached.presence === "object") {
      setPresence(cached.presence as PresenceSnapshot);
    }
    if (cached.spotifyPlayback && typeof cached.spotifyPlayback === "object") {
      setSpotifyPlayback(cached.spotifyPlayback as SpotifyPlayback);
      spotifyPlaybackFetchedAtRef.current = cached.savedAt;
    }
    if (Array.isArray(cached.spotifyDevices)) {
      setSpotifyDevices(cached.spotifyDevices as SpotifyDevice[]);
    }
    // Paint last-good payloads once per mount; live polls revalidate.
  }, []);
  useEffect(() => {
    widgetEnabledRef.current = widgetLayout.enabled;
  }, [widgetLayout.enabled]);
  useEffect(() => {
    const wasExpanded = widgetsExpandedRef.current;
    widgetsExpandedRef.current = widgetsExpanded;
    // Expanded page shows the full catalog — refetch so disabled widgets
    // are not stuck on "Loading…" after fetchBoard previously skipped them.
    if (widgetsExpanded && !wasExpanded) {
      void fetchBoardRef.current().catch(() => {});
    }
  }, [widgetsExpanded]);

  async function persistWidgetLayout(next: BoardWidgetLayout) {
    const prevEnabled = widgetLayout.enabled;
    setWidgetLayout(next);
    widgetEnabledRef.current = next.enabled;
    try {
      const res = await fetch("/api/board/widgets", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(next),
      });
      if (res.ok) {
        const normalized = normalizeBoardWidgetLayout(await res.json());
        setWidgetLayout(normalized);
        widgetEnabledRef.current = normalized.enabled;
      }
    } catch {
      /* keep optimistic local layout */
    }
    // Newly enabled widgets need a fetch; disabled ones can drop stale payload.
    const enabledChanged = BOARD_WIDGET_KEYS.some(
      (k) => prevEnabled[k] !== next.enabled[k],
    );
    if (enabledChanged) void fetchBoardRef.current().catch(() => {});
  }

  function toggleWidgetEnabled(key: BoardWidgetKey) {
    const enabled = !widgetLayout.enabled[key];
    trackUx("widget.enable", { widget: key, enabled });
    void persistWidgetLayout(setBoardWidgetEnabled(widgetLayout, key, enabled));
  }

  function moveWidget(key: BoardWidgetKey, direction: "up" | "down") {
    void persistWidgetLayout(moveBoardWidget(widgetLayout, key, direction));
  }

  const urlBanner = useMemo(() => {
    const err = search.get("google_error");
    if (err) return `Google: ${err}`;
    if (search.get("google") === "linked") return "Google Calendar linked.";
    const nestPcmErr = search.get("nest_pcm_error");
    if (nestPcmErr) return `Nest authorize: ${nestPcmErr}`;
    if (search.get("nest_pcm") === "linked") {
      return "Nest home/devices authorized — indoor climate should update shortly.";
    }
    const spotifyErr = search.get("spotify_error");
    if (spotifyErr) return `Spotify: ${spotifyErr}`;
    if (search.get("spotify") === "linked") return "Spotify linked.";
    return null;
  }, [search]);

  const alertText = message ?? urlBanner;
  /** Exact text of the last dismissed alert; cleared when there is no alert. */
  const [dismissedAlertSignature, setDismissedAlertSignature] = useState<
    string | null
  >(null);
  useEffect(() => {
    if (alertText !== null) return;
    queueMicrotask(() => {
      setDismissedAlertSignature(null);
    });
  }, [alertText]);
  const showBanner =
    Boolean(alertText) && alertText !== dismissedAlertSignature;
  const calendarComfortable = !showBanner;

  function dismissAlertBanner() {
    if (alertText) setDismissedAlertSignature(alertText);
  }

  useEffect(() => {
    if (alertText == null || alertText === dismissedAlertSignature) return;
    const id = window.setTimeout(() => {
      setDismissedAlertSignature(alertText);
    }, 5000);
    return () => window.clearTimeout(id);
  }, [alertText, dismissedAlertSignature]);

  const markSpotifyUnlinked = useCallback((notice?: string) => {
    setLiveStatus((prev) => {
      const base = prev ?? readCachedAuthStatus();
      if (!base) return prev;
      const next = {
        ...base,
        spotifyLinked: false,
        spotifyHasStreamingScope: null,
      };
      writeCachedAuthStatus(next);
      return next;
    });
    setSpotifyPlayback(null);
    setSpotifyDevices([]);
    setSpotifySdkReady(false);
    setSpotifySdkDeviceId(null);
    setSpotifySelectedDeviceId("");
    spotifyPollDeviceIdRef.current = undefined;
    spotifyPlaybackFetchedAtRef.current = null;
    if (notice) setSpotifyNotice(notice);
  }, []);

  const fetchSpotifyDevices = useCallback(
    async (
      signal?: AbortSignal,
      parts?: ObsPart[],
    ): Promise<SpotifyDevice[] | null> => {
      const { res: dRes, part } = await timedFetch(
        "spotify.devices",
        "/api/spotify/devices",
        { signal },
      );
      parts?.push(part);
      if (signal?.aborted) return null;
      if (dRes.status === 401) {
        const j = (await dRes.json().catch(() => ({}))) as { error?: string };
        markSpotifyUnlinked(
          j.error || "Spotify link expired. Re-link Spotify on the board.",
        );
        return [];
      }
      if (!dRes.ok) {
        const j = (await dRes.json().catch(() => ({}))) as { error?: string };
        const notice = spotifyPollErrorNotice(j.error);
        if (notice) setSpotifyNotice(notice);
        return null;
      }
      const data = (await dRes.json()) as { devices?: SpotifyDevice[] };
      const devices = data.devices ?? [];
      setSpotifyDevices(devices);
      setSpotifyKnownDevices((prev) => {
        const map = new Map<string, SpotifyDevice>();
        for (const d of prev) {
          if (d.id) map.set(d.id, d);
        }
        for (const d of devices) {
          if (d.id) map.set(d.id, d);
        }
        return Array.from(map.values());
      });
      return devices;
    },
    [markSpotifyUnlinked],
  );

  const fetchBoard = useCallback(
    async (signal?: AbortSignal) => {
      const pollStarted = performance.now();
      const parts: ObsPart[] = [];
      const pollGen = ++boardPollGenRef.current;
      setBoardPollBusy(true);
      const finishPoll = () => {
        if (boardPollGenRef.current === pollGen) setBoardPollBusy(false);
      };

      try {
      const { res: sRes, part: statusPart } = await timedFetch(
        "auth.status",
        "/api/auth/status",
        { signal },
      );
      parts.push(statusPart);
      if (!sRes.ok) return;
      const s = (await sRes.json()) as Status;
      if (signal?.aborted) return;
      writeCachedAuthStatus(s);
      setLiveStatus((prev) =>
        statusBoardKey(prev) === statusBoardKey(s) ? prev : s,
      );
      setUxActor({
        email: s.signedInGoogle?.email ?? null,
        signedIn: Boolean(s.signedInGoogle?.email),
        wall: Boolean(s.signedInGoogle?.email && s.chatSessionsEnabled),
      });

      try {
        const { res: layoutRes, part: layoutPart } = await timedFetch(
          "board.widgets",
          "/api/board/widgets",
          { signal },
        );
        parts.push(layoutPart);
        if (!signal?.aborted && layoutRes.ok) {
          const layoutJson = (await layoutRes.json()) as unknown;
          const nextLayout = normalizeBoardWidgetLayout(layoutJson);
          // Apply enabled flags before widget fetches so skip/poll decisions
          // match the server layout on this same pass (not a stale first paint).
          widgetEnabledRef.current = nextLayout.enabled;
          setWidgetLayout((prev) => {
            if (
              prev.order.length === nextLayout.order.length &&
              prev.order.every((k, i) => k === nextLayout.order[i]) &&
              BOARD_WIDGET_KEYS.every((k) => prev.enabled[k] === nextLayout.enabled[k])
            ) {
              return prev;
            }
            return nextLayout;
          });
        }
      } catch {
        /* keep defaults */
      }

      const enabled = widgetEnabledRef.current;

      // Skip cloud/LAN fetches for widgets the wall has turned off — unless the
      // dedicated Widgets page is expanded, which shows the full catalog.
      // Weather still feeds calendar day icons even when the Weather widget is
      // hidden. Run calendar + wanted widgets in parallel — Google Calendar must
      // not serialize ahead of Hue / Spotify / Petlibro / Nest on the same poll.
      const runWidgetTask = (task: () => Promise<void>) =>
        task().catch(() => {
          /* one widget failure must not reject the whole poll */
        });

      const widgetTasks: Promise<void>[] = [];
      const wantWidget = (key: BoardWidgetKey) =>
        enabled[key] || widgetsExpandedRef.current;
      /** Widget-only results — applied once after all tasks so calendar does not thrash. */
      const widgetPatch: WidgetPollPatch = {};

      if (s.googleLinked) {
        widgetTasks.push(
          runWidgetTask(async () => {
            let activeCalendarId = selectedCalendarId;
            const { res: listRes, part: calListPart } = await timedFetch(
              "calendar.calendars",
              "/api/calendar/calendars",
              { signal },
            );
            parts.push(calListPart);
            if (signal?.aborted) return;
            if (listRes.ok) {
              const listData = (await listRes.json()) as {
                calendars: CalendarOption[];
              };
              const options = listData.calendars ?? [];
              setCalendars((prev) =>
                sameCalendarOptions(prev, options) ? prev : options,
              );
              const stillExists =
                selectedCalendarId === "__all__" ||
                options.some((c) => c.id === selectedCalendarId);
              if (!stillExists) {
                const preferred = pickDefaultCalendarId(options);
                activeCalendarId = preferred;
                setSelectedCalendarId(preferred);
              } else if (!userChoseCalendarExplicitly()) {
                const berkeleyCal = options.find(
                  (c) => c.summary.trim().toLowerCase() === "berkeley",
                );
                if (berkeleyCal && selectedCalendarId !== berkeleyCal.id) {
                  const primaryCal = options.find((c) => c.primary);
                  const onGenericPrimary =
                    selectedCalendarId === "primary" ||
                    Boolean(primaryCal && selectedCalendarId === primaryCal.id);
                  if (onGenericPrimary) {
                    activeCalendarId = berkeleyCal.id;
                    setSelectedCalendarId(berkeleyCal.id);
                  }
                }
              }
            }

            const { res: cRes, part: eventsPart } = await timedFetch(
              "calendar.events",
              `/api/calendar/events?from=${encodeURIComponent(fetchIso.from)}&to=${encodeURIComponent(fetchIso.to)}&calendarId=${encodeURIComponent(activeCalendarId)}`,
              { signal },
            );
            parts.push(eventsPart);
            if (signal?.aborted) return;
            let rangeEvents: CalendarEvent[] = [];
            if (cRes.status === 401) {
              setEvents((prev) => (prev.length === 0 ? prev : []));
            } else if (cRes.ok) {
              const data = (await cRes.json()) as { events: CalendarEvent[] };
              rangeEvents = data.events ?? [];
              setEvents((prev) =>
                sameCalendarEvents(prev, rangeEvents) ? prev : rangeEvents,
              );
            }

            // Today strip: derive from the range fetch when today is already
            // covered (home 3-week view). Avoids a second Google round-trip that
            // was the exclusive slow part on wall polls (~5–6s).
            const tz = displayTz.displayTimeZone;
            const todayKey = dateKeyInTimeZone(new Date(), tz);
            if (rangeCoversDateKey(rangeKeys, todayKey) && cRes.ok) {
              const derived = eventsOverlappingLocalDay(
                rangeEvents,
                new Date(),
                tz,
              );
              setTodayEvents((prev) =>
                sameCalendarEvents(prev, derived) ? prev : derived,
              );
              parts.push({
                name: "calendar.events.today",
                ms: 0,
                status: 200,
                outcome: classifyObsOutcome(200, 0),
              });
            } else if (cRes.status === 401) {
              setTodayEvents((prev) => (prev.length === 0 ? prev : []));
            } else {
              const todayFrom = new Date();
              todayFrom.setHours(0, 0, 0, 0);
              const todayTo = new Date(todayFrom);
              todayTo.setDate(todayTo.getDate() + 1);
              const { res: tRes, part: todayPart } = await timedFetch(
                "calendar.events.today",
                `/api/calendar/events?from=${encodeURIComponent(todayFrom.toISOString())}&to=${encodeURIComponent(todayTo.toISOString())}&calendarId=${encodeURIComponent(activeCalendarId)}`,
                { signal },
              );
              parts.push(todayPart);
              if (signal?.aborted) return;
              if (tRes.status === 401) {
                setTodayEvents((prev) => (prev.length === 0 ? prev : []));
              } else if (tRes.ok) {
                const data = (await tRes.json()) as { events: CalendarEvent[] };
                const next = data.events ?? [];
                setTodayEvents((prev) =>
                  sameCalendarEvents(prev, next) ? prev : next,
                );
              }
            }
          }),
        );
      } else {
        setCalendars((prev) => (prev.length === 0 ? prev : []));
        setSelectedCalendarId("primary");
        clearCalendarExplicitChoice();
        setEvents((prev) => (prev.length === 0 ? prev : []));
        setTodayEvents((prev) => (prev.length === 0 ? prev : []));
      }

      if (s.hueReady && wantWidget("hue")) {
        widgetTasks.push(
          runWidgetTask(async () => {
            const [hTimed, lTimed] = await Promise.all([
              timedFetch("hue.areas", "/api/hue/areas", { signal }),
              timedFetch("hue.lights", "/api/hue/lights", { signal }),
            ]);
            parts.push(hTimed.part, lTimed.part);
            const hRes = hTimed.res;
            const lRes = lTimed.res;
            if (signal?.aborted) return;
            if (hRes.status === 501) {
              widgetPatch.areas = [];
              widgetPatch.hueError = null;
              widgetPatch.hueNeedsPair = false;
            } else if (hRes.ok) {
              const data = (await hRes.json()) as { areas: HueArea[] };
              widgetPatch.areas = data.areas ?? [];
              widgetPatch.hueError = null;
              widgetPatch.hueNeedsPair = false;
            } else {
              widgetPatch.areas = [];
              const j = (await hRes.json().catch(() => ({}))) as {
                error?: string;
                hint?: string;
                code?: string;
              };
              widgetPatch.hueError =
                [j.error, j.hint].filter(Boolean).join(" — ") ||
                "Hue bridge unreachable";
              widgetPatch.hueNeedsPair =
                hRes.status === 401 || j.code === "unauthorized";
            }
            if (lRes.ok) {
              const lightData = (await lRes.json()) as {
                lights?: { on?: boolean; reachable?: boolean }[];
              };
              widgetPatch.hueAnyLightOn =
                lightData.lights?.some((l) => l.on && l.reachable !== false) ??
                false;
            } else {
              widgetPatch.hueAnyLightOn = false;
            }
          }),
        );
      } else {
        widgetPatch.areas = [];
        widgetPatch.hueAnyLightOn = false;
        widgetPatch.hueError = null;
        widgetPatch.hueNeedsPair = false;
      }

      if (s.spotifyConfigured && s.spotifyLinked && wantWidget("spotify")) {
        if (s.spotifyHasStreamingScope === false) {
          setSpotifyNotice(
            "Spotify link is missing the streaming scope. Re-link Spotify for the FamilyBoard Web Player.",
          );
        }
        widgetTasks.push(
          runWidgetTask(async () => {
            try {
              const { res: pRes, part } = await timedFetch(
                "spotify.now-playing",
                "/api/spotify/now-playing",
                { signal },
              );
              parts.push(part);
              if (signal?.aborted) return;
              if (pRes.status === 401) {
                const j = (await pRes.json().catch(() => ({}))) as {
                  error?: string;
                };
                markSpotifyUnlinked(
                  j.error ||
                    "Spotify link expired. Re-link Spotify on the board.",
                );
                return;
              }
              if (pRes.ok) {
                const data = (await pRes.json()) as {
                  playback?: SpotifyPlayback | null;
                };
                const playback = data.playback ?? null;
                spotifyPlaybackFetchedAtRef.current = Date.now();
                setSpotifyPlayback((prev) =>
                  shouldApplySpotifyPlayback(prev, playback) ? playback : prev,
                );
                setSpotifyNotice((prev) => clearSpotifyUnreachableNotice(prev));
              } else {
                const j = (await pRes.json().catch(() => ({}))) as {
                  error?: string;
                };
                const notice = spotifyPollErrorNotice(j.error);
                if (notice) setSpotifyNotice(notice);
                setSpotifyPlayback((prev) =>
                  spotifyPlaybackAfterPollFailure(
                    prev,
                    spotifyPlaybackFetchedAtRef.current,
                    Date.now(),
                  ),
                );
              }
              await fetchSpotifyDevices(signal, parts);
            } catch {
              if (signal?.aborted) return;
              setSpotifyNotice(SPOTIFY_UNREACHABLE_NOTICE);
              setSpotifyPlayback((prev) =>
                spotifyPlaybackAfterPollFailure(
                  prev,
                  spotifyPlaybackFetchedAtRef.current,
                  Date.now(),
                ),
              );
            }
          }),
        );
      } else {
        setSpotifyPlayback(null);
        setSpotifyDevices([]);
        spotifyPlaybackFetchedAtRef.current = null;
        if (!(s.spotifyConfigured && s.spotifyLinked)) {
          setSpotifySdkReady(false);
          setSpotifySdkDeviceId(null);
          setSpotifySelectedDeviceId("");
        }
      }

      if (s.weatherConfigured) {
        // Weather feeds calendar day icons — apply as soon as ready (with
        // equality), do not wait for slow CatLink/Nest in the coalesce batch.
        widgetTasks.push(
          runWidgetTask(async () => {
            const { res: wRes, part } = await timedFetch(
              "weather",
              "/api/weather",
              { signal },
            );
            parts.push(part);
            if (signal?.aborted) return;
            if (wRes.status === 501) {
              setWeather((prev) => (prev == null ? prev : null));
            } else if (wRes.ok) {
              const next = (await wRes.json()) as Record<string, unknown>;
              setWeather((prev) =>
                sameJsonSnapshot(prev, next) ? prev : next,
              );
            }
          }),
        );
      } else {
        setWeather((prev) => (prev == null ? prev : null));
      }

      if (s.catlinkConfigured && wantWidget("catlink")) {
        widgetTasks.push(
          runWidgetTask(async () => {
            const { res: catRes, part } = await timedFetch(
              "catlink",
              "/api/catlink",
              { signal },
            );
            parts.push(part);
            if (signal?.aborted) return;
            widgetPatch.catlinkTouched = true;
            if (catRes.status === 501) {
              widgetPatch.catlink = null;
            } else if (catRes.ok) {
              widgetPatch.catlink = (await catRes.json()) as CatlinkSnapshot;
            } else {
              widgetPatch.catlink = null;
            }
          }),
        );
      } else {
        widgetPatch.catlinkTouched = true;
        widgetPatch.catlink = null;
      }

      if (s.petlibroConfigured && wantWidget("petlibro")) {
        widgetTasks.push(
          runWidgetTask(async () => {
            const { res: petRes, part } = await timedFetch(
              "petlibro",
              "/api/petlibro",
              { signal },
            );
            parts.push(part);
            if (signal?.aborted) return;
            widgetPatch.petlibroTouched = true;
            if (petRes.status === 501) {
              widgetPatch.petlibro = null;
            } else if (petRes.ok) {
              widgetPatch.petlibro = (await petRes.json()) as PetlibroSnapshot;
            } else {
              const err = (await petRes.json().catch(() => ({}))) as {
                error?: string;
              };
              widgetPatch.petlibro = {
                devices: [],
                error: err.error || "Petlibro unavailable",
              };
            }
          }),
        );
      } else {
        widgetPatch.petlibroTouched = true;
        widgetPatch.petlibro = null;
      }

      if (s.googleLinked && s.nestConfigured && wantWidget("nest")) {
        widgetTasks.push(
          runWidgetTask(async () => {
            const { res: nRes, part } = await timedFetch(
              "nest.indoor",
              "/api/nest/indoor",
              { signal },
            );
            parts.push(part);
            if (signal?.aborted) return;
            widgetPatch.indoorTouched = true;
            const data = (await nRes.json().catch(() => ({}))) as IndoorClimate & {
              error?: string;
            };
            if (nRes.ok) {
              widgetPatch.indoorClimate = data;
            } else {
              widgetPatch.indoorClimate = {
                hasData: false,
                error: data.error || "Nest indoor climate unavailable.",
                history: data.history,
              };
            }
          }),
        );
      } else {
        widgetPatch.indoorTouched = true;
        widgetPatch.indoorClimate = null;
      }

      if (wantWidget("presence")) {
        widgetTasks.push(
          runWidgetTask(async () => {
            const { res: pRes, part } = await timedFetch(
              "presence",
              "/api/presence",
              { signal },
            );
            parts.push(part);
            if (signal?.aborted) return;
            widgetPatch.presenceTouched = true;
            if (pRes.ok) {
              widgetPatch.presence = (await pRes.json()) as PresenceSnapshot;
            } else {
              widgetPatch.presence = null;
            }
          }),
        );
      } else {
        widgetPatch.presenceTouched = true;
        widgetPatch.presence = null;
      }

      await Promise.all(widgetTasks);
      if (signal?.aborted) return;

      // One sync batch for widget-only state (calendar already applied above).
      if (widgetPatch.areas !== undefined) {
        const nextAreas = widgetPatch.areas;
        setAreas((prev) =>
          hueAreasBoardKey(prev) === hueAreasBoardKey(nextAreas)
            ? prev
            : nextAreas,
        );
      }
      if (widgetPatch.hueAnyLightOn !== undefined) {
        setHueAnyLightOn((prev) =>
          prev === widgetPatch.hueAnyLightOn ? prev : widgetPatch.hueAnyLightOn!,
        );
      }
      if (widgetPatch.hueError !== undefined) {
        setHueError((prev) =>
          prev === widgetPatch.hueError ? prev : widgetPatch.hueError!,
        );
      }
      if (widgetPatch.hueNeedsPair !== undefined) {
        setHueNeedsPair((prev) =>
          prev === widgetPatch.hueNeedsPair ? prev : widgetPatch.hueNeedsPair!,
        );
      }
      if (widgetPatch.catlinkTouched) {
        const next = widgetPatch.catlink ?? null;
        setCatlink((prev) => (sameJsonSnapshot(prev, next) ? prev : next));
      }
      if (widgetPatch.petlibroTouched) {
        const next = widgetPatch.petlibro ?? null;
        setPetlibro((prev) => (sameJsonSnapshot(prev, next) ? prev : next));
      }
      if (widgetPatch.indoorTouched) {
        const next = widgetPatch.indoorClimate ?? null;
        setIndoorClimate((prev) =>
          sameJsonSnapshot(prev, next) ? prev : next,
        );
      }
      if (widgetPatch.presenceTouched) {
        const next = widgetPatch.presence ?? null;
        setPresence((prev) => (sameJsonSnapshot(prev, next) ? prev : next));
      }

      reportBoardObs({
        kind: "board.poll",
        totalMs: Math.round(performance.now() - pollStarted),
        parts,
        source: "board",
      });
      } finally {
        finishPoll();
      }
    },
    [
      fetchIso.from,
      fetchIso.to,
      rangeKeys.fromKey,
      rangeKeys.toInclusiveKey,
      selectedCalendarId,
      displayTz.displayTimeZone,
      fetchSpotifyDevices,
      markSpotifyUnlinked,
    ],
  );

  useEffect(() => {
    fetchBoardRef.current = fetchBoard;
  }, [fetchBoard]);

  useEffect(() => {
    if (!snapshotWriteReadyRef.current || status === null) return;
    const id = window.setTimeout(() => {
      writeBoardSnapshotCache({
        v: 1,
        savedAt: Date.now(),
        scope: boardSnapshotScope(status.signedInGoogle?.email),
        fromKey: rangeKeys.fromKey,
        toInclusiveKey: rangeKeys.toInclusiveKey,
        selectedCalendarId,
        widgetLayout,
        calendars,
        events,
        todayEvents,
        weather,
        areas,
        hueAnyLightOn,
        hueError,
        hueNeedsPair,
        catlink,
        petlibro,
        indoorClimate,
        presence,
        spotifyPlayback,
        spotifyDevices,
      });
    }, 200);
    return () => window.clearTimeout(id);
  }, [
    status,
    rangeKeys.fromKey,
    rangeKeys.toInclusiveKey,
    selectedCalendarId,
    widgetLayout,
    calendars,
    events,
    todayEvents,
    weather,
    areas,
    hueAnyLightOn,
    hueError,
    hueNeedsPair,
    catlink,
    petlibro,
    indoorClimate,
    presence,
    spotifyPlayback,
    spotifyDevices,
  ]);

  useEffect(() => {
    if (!pollsActive) return;
    const ac = new AbortController();
    const id = window.setTimeout(() => {
      void fetchBoard(ac.signal).catch(() => {});
    }, 0);
    return () => {
      window.clearTimeout(id);
      ac.abort();
    };
  }, [fetchBoard, pollsActive]);

  useEffect(() => {
    if (!pollsActive) return;
    const id = window.setInterval(() => {
      // Avoid replacing the widget tree under an active finger scroll (false taps).
      if (scrollBusyRef.current) return;
      const ac = new AbortController();
      void fetchBoard(ac.signal).catch(() => {});
    }, 60_000);
    return () => window.clearInterval(id);
  }, [fetchBoard, pollsActive]);

  const spotifyWidgetEnabled =
    widgetLayout.enabled.spotify || widgetsExpanded;
  const spotifyIsPlayingForPoll = Boolean(spotifyPlayback?.is_playing);

  useEffect(() => {
    if (!pollsActive) {
      spotifyPollDeviceIdRef.current = undefined;
      return;
    }
    if (
      !status?.spotifyConfigured ||
      !status.spotifyLinked ||
      !spotifyWidgetEnabled
    ) {
      spotifyPollDeviceIdRef.current = undefined;
      return;
    }

    let cancelled = false;
    const pollMs = spotifyIsPlayingForPoll
      ? SPOTIFY_PLAYING_POLL_MS
      : SPOTIFY_IDLE_POLL_MS;

    async function tickSpotifyConnectState() {
      if (cancelled) return;
      // Mid-scroll Board re-renders make widget buttons eat the gesture as a click.
      if (scrollBusyRef.current) return;
      try {
        const pRes = await fetch("/api/spotify/now-playing");
        if (cancelled) return;
        if (pRes.status === 401) {
          const j = (await pRes.json().catch(() => ({}))) as { error?: string };
          markSpotifyUnlinked(
            j.error || "Spotify link expired. Re-link Spotify on the board.",
          );
          return;
        }
        if (!pRes.ok) {
          const j = (await pRes.json().catch(() => ({}))) as { error?: string };
          const notice = spotifyPollErrorNotice(j.error);
          if (notice) setSpotifyNotice(notice);
          setSpotifyPlayback((prev) =>
            spotifyPlaybackAfterPollFailure(
              prev,
              spotifyPlaybackFetchedAtRef.current,
              Date.now(),
            ),
          );
          return;
        }
        const data = (await pRes.json()) as { playback?: SpotifyPlayback | null };
        if (cancelled) return;
        if (scrollBusyRef.current) return;
        const playback = data.playback ?? null;
        const nextId = playback?.device?.id ?? null;
        const deviceChanged = spotifyPollDeviceIdRef.current !== nextId;
        if (deviceChanged) {
          spotifyPollDeviceIdRef.current = nextId;
          await fetchSpotifyDevices();
          if (cancelled || scrollBusyRef.current) return;
        }
        if (!cancelled) {
          spotifyPlaybackFetchedAtRef.current = Date.now();
          setSpotifyPlayback((prev) =>
            shouldApplySpotifyPlayback(prev, playback) ? playback : prev,
          );
          setSpotifyNotice((prev) => clearSpotifyUnreachableNotice(prev));
        }
      } catch {
        if (cancelled) return;
        setSpotifyNotice(SPOTIFY_UNREACHABLE_NOTICE);
        setSpotifyPlayback((prev) =>
          spotifyPlaybackAfterPollFailure(
            prev,
            spotifyPlaybackFetchedAtRef.current,
            Date.now(),
          ),
        );
      }
    }

    void tickSpotifyConnectState();
    const intervalId = window.setInterval(
      () => void tickSpotifyConnectState(),
      pollMs,
    );
    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
    };
  }, [
    status?.spotifyConfigured,
    status?.spotifyLinked,
    spotifyWidgetEnabled,
    spotifyIsPlayingForPoll,
    fetchSpotifyDevices,
    markSpotifyUnlinked,
    pollsActive,
  ]);

  useEffect(() => {
    // Keep the Web Playback SDK connected while the Board is parked (AI tab) so
    // music does not drop when flipping mobile screens.
    if (!status?.spotifyConfigured || !status.spotifyLinked) {
      spotifyPlayerRef.current?.disconnect();
      spotifyPlayerRef.current = null;
      return;
    }

    let cancelled = false;

    const setup = () => {
      if (cancelled) return;
      const sdk = window.Spotify;
      if (!sdk?.Player) return;
      if (spotifyPlayerRef.current) return;

      const player = new sdk.Player({
        name: "FamilyBoard Web Player",
        getOAuthToken: (cb) => {
          void fetch("/api/spotify/sdk-token")
            .then(async (r) => {
              const j = (await r.json().catch(() => ({}))) as {
                accessToken?: string;
                error?: string;
              };
              if (!r.ok || !j.accessToken) {
                if (r.status === 401) {
                  markSpotifyUnlinked(
                    j.error ||
                      "Spotify link expired. Re-link Spotify on the board.",
                  );
                } else if (j.error) {
                  setSpotifyNotice(j.error);
                }
                cb("");
                return;
              }
              cb(j.accessToken);
            })
            .catch(() => cb(""));
        },
        volume: 0.7,
      });

      player.addListener("ready", (arg) => {
        if (cancelled) return;
        const x = arg as { device_id?: string };
        if (x.device_id) setSpotifySdkDeviceId(x.device_id);
        setSpotifySdkReady(true);
        void fetchBoard();
      });
      player.addListener("not_ready", () => {
        if (cancelled) return;
        setSpotifySdkReady(false);
      });
      player.addListener("authentication_error", (arg) => {
        if (cancelled) return;
        const x = arg as { message?: string };
        setSpotifyNotice(`Spotify web player auth error${x.message ? `: ${x.message}` : ""}`);
      });
      player.addListener("account_error", (arg) => {
        if (cancelled) return;
        const x = arg as { message?: string };
        setSpotifyNotice(
          `Spotify web player account error${x.message ? `: ${x.message}` : ""}`,
        );
      });
      player.addListener("playback_error", (arg) => {
        if (cancelled) return;
        const x = arg as { message?: string };
        setSpotifyNotice(
          `Spotify web player playback error${x.message ? `: ${x.message}` : ""}`,
        );
      });

      void player.connect().then((ok) => {
        if (cancelled) return;
        setSpotifySdkReady(ok);
      });
      spotifyPlayerRef.current = player;
    };

    const existing = document.querySelector(
      'script[src="https://sdk.scdn.co/spotify-player.js"]',
    ) as HTMLScriptElement | null;
    if (window.Spotify?.Player) {
      setup();
    } else if (existing) {
      const prev = window.onSpotifyWebPlaybackSDKReady;
      window.onSpotifyWebPlaybackSDKReady = () => {
        prev?.();
        setup();
      };
    } else {
      const script = document.createElement("script");
      script.src = "https://sdk.scdn.co/spotify-player.js";
      script.async = true;
      document.body.appendChild(script);
      const prev = window.onSpotifyWebPlaybackSDKReady;
      window.onSpotifyWebPlaybackSDKReady = () => {
        prev?.();
        setup();
      };
    }

    return () => {
      cancelled = true;
    };
  }, [
    status?.spotifyConfigured,
    status?.spotifyLinked,
    fetchBoard,
    markSpotifyUnlinked,
  ]);

  useEffect(() => {
    const knownIds = new Set(
      spotifyDevices.map((d) => d.id).filter((id): id is string => Boolean(id)),
    );
    const activeDeviceId =
      spotifyDevices.find((d) => d.is_active)?.id ?? spotifyPlayback?.device?.id ?? "";
    if (spotifySdkDeviceId) knownIds.add(spotifySdkDeviceId);
    if (knownIds.size === 0) {
      if (spotifySelectedDeviceId) {
        queueMicrotask(() => {
          setSpotifySelectedDeviceId("");
        });
      }
      return;
    }
    if (spotifySelectedDeviceId && knownIds.has(spotifySelectedDeviceId)) return;
    const preferred = activeDeviceId || spotifySdkDeviceId || "";
    queueMicrotask(() => {
      setSpotifySelectedDeviceId(preferred);
    });
  }, [spotifyDevices, spotifyPlayback?.device?.id, spotifySdkDeviceId, spotifySelectedDeviceId]);

  useEffect(() => {
    try {
      localStorage.setItem(
        SPOTIFY_KNOWN_DEVICES_KEY,
        JSON.stringify(spotifyKnownDevices.slice(0, 64)),
      );
    } catch {
      // ignore storage failures
    }
  }, [spotifyKnownDevices]);

  useEffect(() => {
    try {
      localStorage.setItem(
        SPOTIFY_RECENT_ITEMS_KEY,
        JSON.stringify(spotifyRecentItems.slice(0, 30)),
      );
    } catch {
      // ignore storage failures
    }
  }, [spotifyRecentItems]);

  function addSpotifyRecentItem(item: Omit<SpotifyRecentItem, "addedAt">) {
    setSpotifyRecentItems((prev) => {
      const deduped = prev.filter((x) => !(x.kind === item.kind && x.id === item.id));
      return [{ ...item, addedAt: Date.now() }, ...deduped].slice(0, 30);
    });
  }

  function mergeSpotifyRecentItems(
    primary: SpotifyRecentItem[],
    secondary: SpotifyRecentItem[],
  ): SpotifyRecentItem[] {
    const byKey = new Map<string, SpotifyRecentItem>();
    for (const item of [...primary, ...secondary]) {
      const key = `${item.kind}:${item.id}`;
      const existing = byKey.get(key);
      if (!existing || item.addedAt > existing.addedAt) {
        byKey.set(key, item);
      }
    }
    return Array.from(byKey.values())
      .sort((a, b) => b.addedAt - a.addedAt)
      .slice(0, 30);
  }

  const refreshSpotifyAccountRecent = useCallback(async () => {
    setSpotifyRecentError(null);
    const res = await fetch("/api/spotify/recent?limit=20");
    if (!res.ok) {
      setSpotifyRecentSource("local");
      if (res.status === 403) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        const msg =
          j.error ??
          "Recent playback scope missing. Re-link Spotify to enable account recent history.";
        setSpotifyNotice(msg);
        setSpotifyRecentError(msg);
      } else {
        setSpotifyRecentError("Could not load Spotify account recent history.");
      }
      return;
    }
    const data = (await res.json()) as { recent?: SpotifyRecentItem[] };
    const recent = data.recent ?? [];
    if (recent.length > 0) setSpotifyRecentSource("account");
    setSpotifyRecentItems((prev) => mergeSpotifyRecentItems(recent, prev));
  }, []);

  const refreshSpotifyFeatured = useCallback(async () => {
    setSpotifyFeaturedError(null);
    setSpotifyFeaturedLoading(true);
    try {
      const res = await fetch("/api/spotify/featured?limit=20");
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        setSpotifyFeaturedError(j.error || "Could not load featured playlists.");
        return;
      }
      const data = (await res.json()) as { playlists?: SpotifySearchPlaylist[] };
      setSpotifyFeaturedPlaylists(data.playlists ?? []);
    } finally {
      setSpotifyFeaturedLoading(false);
    }
  }, []);

  useEffect(() => {
    if (spotifyVolumePending === null) return;
    const device =
      spotifyDevices.find((d) => d.is_active) ?? spotifyPlayback?.device ?? null;
    const confirmed = Math.round(device?.volume_percent ?? -1);
    if (confirmed === spotifyVolumePending) {
      queueMicrotask(() => setSpotifyVolumePending(null));
    }
  }, [spotifyVolumePending, spotifyDevices, spotifyPlayback?.device]);

  const openNewEventModal = useCallback((forDay?: Date) => {
    setNewSummaryKey((k) => k + 1);
    setNewAllDay(false);
    setNewTimes(initialNewEventRange(displayTz.displayTimeZone, forDay));
    setNewRepeat("none");
    setNewInterval(1);
    setNewByDay([]);
    setNewUntil("");
    setNewEventOpen(true);
  }, [displayTz.displayTimeZone]);

  function onNewAllDayChange(checked: boolean) {
    if (checked) {
      setNewTimes((t) => {
        const startKey = t.start.trim().slice(0, 10);
        const endKeyRaw = t.end.trim().slice(0, 10);
        const safeStart = DATE_KEY_RE.test(startKey)
          ? startKey
          : dateKeyInTimeZone(new Date(), displayTz.displayTimeZone);
        let endKey = DATE_KEY_RE.test(endKeyRaw) ? endKeyRaw : safeStart;
        if (endKey < safeStart) endKey = safeStart;
        return { start: safeStart, end: endKey };
      });
    } else {
      setNewTimes((t) => {
        const sk = t.start.trim();
        const ek = t.end.trim();
        if (!DATE_KEY_RE.test(sk) || !DATE_KEY_RE.test(ek)) {
          return initialNewEventRange(displayTz.displayTimeZone);
        }
        const last = ek < sk ? sk : ek;
        return {
          start: datetimeLocalForDateKey(sk, 9, 0),
          end: datetimeLocalForDateKey(last, 10, 0),
        };
      });
    }
    setNewAllDay(checked);
  }

  async function addEvent() {
    if (selectedCalendarId === "__all__") {
      setMessage("Pick a specific calendar before creating a new event.");
      return;
    }
    setBusy("add");
    setMessage(null);

    let payload: Record<string, unknown>;
    if (newAllDay) {
      const startKey = newTimes.start.trim();
      const lastInclusive = newTimes.end.trim();
      if (!DATE_KEY_RE.test(startKey) || !DATE_KEY_RE.test(lastInclusive)) {
        setBusy(null);
        setMessage("Start and end must be valid dates.");
        return;
      }
      const startD = parseLocalDateKey(startKey);
      const lastD = parseLocalDateKey(lastInclusive);
      if (lastD < startD) {
        setBusy(null);
        setMessage("End date must be on or after the start date.");
        return;
      }
      const exclusiveEnd = addDateKeyDays(lastInclusive, 1);
      payload = {
        summary: newSummaryRef.current?.value ?? "",
        calendarId: selectedCalendarId,
        allDay: true,
        startDate: startKey,
        endDate: exclusiveEnd,
      };
    } else {
      const startIso = isoFromDatetimeLocalInZone(
        newTimes.start,
        displayTz.displayTimeZone,
      );
      const endIso = isoFromDatetimeLocalInZone(
        newTimes.end,
        displayTz.displayTimeZone,
      );
      if (!startIso || !endIso) {
        setBusy(null);
        setMessage("Start and end must be valid times.");
        return;
      }
      payload = {
        summary: newSummaryRef.current?.value ?? "",
        start: startIso,
        end: endIso,
        calendarId: selectedCalendarId,
      };
    }

    if (newRepeat !== "none") {
      if (!Number.isInteger(newInterval) || newInterval < 1 || newInterval > 52) {
        setBusy(null);
        setMessage("Repeat interval must be from 1 to 52.");
        return;
      }
      try {
        normalizeRecurrence(
          {
            repeat: newRepeat,
            interval: newInterval,
            byDay: newRepeat === "weekly" ? newByDay : undefined,
            until: newUntil.trim() || undefined,
          },
          newTimes.start.trim().slice(0, 10),
        );
      } catch (e) {
        setBusy(null);
        setMessage(e instanceof Error ? e.message : "Check the repeat settings.");
        return;
      }
      payload.recurrence = {
        repeat: newRepeat,
        interval: newInterval > 1 ? newInterval : undefined,
        byDay: newRepeat === "weekly" ? newByDay : undefined,
        until: newUntil.trim() || undefined,
      };
    }

    const res = await fetch("/api/calendar/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Could not create event");
      return;
    }
    const created = (await res.json().catch(() => ({}))) as { recurrence?: string };
    setMessage(
      created.recurrence
        ? `Event created. Repeats ${created.recurrence}.`
        : "Event created.",
    );
    setNewEventOpen(false);
    await fetchBoard();
  }

  function populateEditFields(ev: CalendarEvent): boolean {
    if (!ev.id) return false;
    if (ev.start?.date) {
      const startKey = ev.start.date;
      const exclusiveEnd =
        ev.end?.date ?? dateKeyLocal(addDays(parseLocalDateKey(startKey), 1));
      setEditAllDay(true);
      setEditSummaryInitial(ev.summary ?? "");
      setEditSummaryKey((k) => k + 1);
      setEditStart(startKey);
      setEditEnd(inclusiveLastDayFromGoogleAllDayEnd(exclusiveEnd));
      return true;
    }
    const s = ev.start?.dateTime;
    const e = ev.end?.dateTime;
    if (!s || !e) return false;
    setEditAllDay(false);
    setEditSummaryInitial(ev.summary ?? "");
    setEditSummaryKey((k) => k + 1);
    setEditStart(toInputValue(s, displayTz.displayTimeZone));
    setEditEnd(toInputValue(e, displayTz.displayTimeZone));
    return true;
  }

  const openEventDetail = useCallback(
    (ev: CalendarEvent) => {
      if (!populateEditFields(ev)) {
        setMessage("Could not open this event.");
        return;
      }
      setEditOpen(ev);
      setEventModalMode("view");
    },
    // populateEditFields closes over displayTz.displayTimeZone
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [displayTz.displayTimeZone],
  );

  function beginEditEvent() {
    if (!editOpen) return;
    if (!populateEditFields(editOpen)) {
      setMessage("Could not edit this event.");
      return;
    }
    setEventModalMode("edit");
  }

  function closeEventModal() {
    setEditOpen(null);
    setEventModalMode("view");
    setEditAllDay(false);
    setEventPlaceWeather(null);
  }

  function addOpenEventToChat() {
    if (!editOpen || !onClipToChat) return;
    const when = eventWhenLabel(editOpen, displayTz.displayTimeZone);
    onClipToChat(
      calendarEventToChatAttachment({
        id: editOpen.id,
        summary: editOpen.summary,
        description: editOpen.description,
        location: editOpen.location,
        htmlLink: editOpen.htmlLink,
        hangoutLink: editOpen.hangoutLink,
        recurringEventId: editOpen.recurringEventId,
        sourceCalendarId: editOpen.sourceCalendarId,
        sourceCalendarSummary: editOpen.sourceCalendarSummary,
        start: editOpen.start,
        end: editOpen.end,
        whenLabel: when.text,
        allDay: when.allDay,
        timeZone: displayTz.displayTimeZone,
      }),
    );
    closeEventModal();
  }

  const eventWeatherDateKeys = useMemo(
    () => (editOpen ? eventInclusiveDateKeys(editOpen) : []),
    [editOpen],
  );

  const eventWeatherLookupKey =
    editOpen && eventModalMode === "view"
      ? `${editOpen.id ?? ""}\u001f${encodeURIComponent(editOpen.location?.trim() ?? "")}\u001f${eventWeatherDateKeys[0] ?? ""}\u001f${eventWeatherDateKeys[eventWeatherDateKeys.length - 1] ?? ""}`
      : null;

  useEffect(() => {
    if (!eventWeatherLookupKey) return;
    const parts = eventWeatherLookupKey.split("\u001f");
    const location = decodeURIComponent(parts[1] ?? "");
    const from = parts[2] ?? "";
    const to = parts[3] ?? from;
    if (!location || !from) return;

    const ac = new AbortController();
    const key = eventWeatherLookupKey;
    void (async () => {
      setEventPlaceWeather({ key, data: null, status: "loading" });
      try {
        const res = await fetch(
          `/api/weather/at?${new URLSearchParams({ q: location, from, to }).toString()}`,
          { signal: ac.signal },
        );
        if (ac.signal.aborted) return;
        if (!res.ok) {
          setEventPlaceWeather({ key, data: null, status: "error" });
          return;
        }
        const json = (await res.json()) as {
          place?: string;
          days?: EventDayWeatherRow[];
          error?: string;
        };
        if (ac.signal.aborted) return;
        const days = Array.isArray(json.days)
          ? json.days.filter(
              (d) =>
                typeof d?.date === "string" &&
                typeof d?.label === "string" &&
                typeof d?.code === "number" &&
                typeof d?.maxF === "number" &&
                typeof d?.minF === "number",
            )
          : [];
        if (typeof json.place === "string" && days.length) {
          setEventPlaceWeather({
            key,
            status: "ready",
            data: { place: json.place, days },
          });
        } else {
          setEventPlaceWeather({ key, data: null, status: "error" });
        }
      } catch {
        if (!ac.signal.aborted) {
          setEventPlaceWeather({ key, data: null, status: "error" });
        }
      }
    })();

    return () => ac.abort();
  }, [eventWeatherLookupKey]);

  const activeEventPlaceWeather =
    eventWeatherLookupKey && eventPlaceWeather?.key === eventWeatherLookupKey
      ? eventPlaceWeather
      : null;
  const eventPlaceWeatherBusy = activeEventPlaceWeather?.status === "loading";
  const eventPlaceWeatherData = activeEventPlaceWeather?.data ?? null;

  const locationWeatherQueryKey = useMemo(() => {
    const locs = new Set<string>();
    for (const ev of [...events, ...todayEvents]) {
      const loc = ev.location?.trim();
      if (loc) locs.add(loc);
    }
    if (!locs.size) return "";
    return `${rangeKeys.fromKey}\u001f${rangeKeys.toInclusiveKey}\u001f${[...locs].sort().join("\u001e")}`;
  }, [events, todayEvents, rangeKeys.fromKey, rangeKeys.toInclusiveKey]);

  useEffect(() => {
    if (!locationWeatherQueryKey) return;
    const parts = locationWeatherQueryKey.split("\u001f");
    const from = parts[0] ?? "";
    const to = parts[1] ?? "";
    const locs = (parts[2] ?? "").split("\u001e").filter(Boolean);
    if (!from || !to || !locs.length) return;

    const ac = new AbortController();
    void (async () => {
      const next: Record<string, LocationWeatherCache> = {};
      await Promise.all(
        locs.map(async (q) => {
          try {
            const res = await fetch(
              `/api/weather/at?${new URLSearchParams({ q, from, to }).toString()}`,
              { signal: ac.signal },
            );
            if (!res.ok || ac.signal.aborted) return;
            const json = (await res.json()) as {
              place?: string;
              days?: EventDayWeatherRow[];
            };
            if (typeof json.place !== "string" || !Array.isArray(json.days)) return;
            const byDate: Record<string, EventDayWeatherRow> = {};
            for (const d of json.days) {
              if (
                typeof d?.date === "string" &&
                typeof d?.code === "number" &&
                typeof d?.maxF === "number" &&
                typeof d?.minF === "number" &&
                typeof d?.label === "string"
              ) {
                byDate[d.date] = d;
              }
            }
            if (Object.keys(byDate).length) {
              next[q] = { place: json.place, byDate };
            }
          } catch {
            /* ignore individual location failures */
          }
        }),
      );
      if (!ac.signal.aborted) {
        setLocationWeatherByQuery((prev) => {
          let changed = false;
          const merged = { ...prev };
          for (const [q, entry] of Object.entries(next)) {
            if (sameJsonSnapshot(prev[q], entry)) continue;
            merged[q] = entry;
            changed = true;
          }
          return changed ? merged : prev;
        });
      }
    })();

    return () => ac.abort();
  }, [locationWeatherQueryKey]);

  const lookupEventDayWeather = useCallback(
    (ev: GEvent, dateKey: string) => {
      const loc = ev.location?.trim();
      if (!loc) return null;
      return locationWeatherByQuery[loc]?.byDate[dateKey] ?? null;
    },
    [locationWeatherByQuery],
  );

  async function saveEdit() {
    if (!editOpen?.id) return;
    const eventCalendarId = editOpen.sourceCalendarId ?? selectedCalendarId;
    if (eventCalendarId === "__all__") {
      setMessage("Unable to determine event calendar. Please refresh and try again.");
      return;
    }
    setBusy("save");
    setMessage(null);

    let patchBody: Record<string, unknown>;
    if (editAllDay) {
      const startKey = editStart.trim();
      const lastInclusive = editEnd.trim();
      if (!DATE_KEY_RE.test(startKey) || !DATE_KEY_RE.test(lastInclusive)) {
        setBusy(null);
        setMessage("Start and end must be valid dates.");
        return;
      }
      const startD = parseLocalDateKey(startKey);
      const lastD = parseLocalDateKey(lastInclusive);
      if (lastD < startD) {
        setBusy(null);
        setMessage("End date must be on or after the start date.");
        return;
      }
      const exclusiveEnd = addDateKeyDays(lastInclusive, 1);
      patchBody = {
        summary: editSummaryRef.current?.value ?? "",
        allDay: true,
        startDate: startKey,
        endDate: exclusiveEnd,
      };
    } else {
      const startIso = isoFromDatetimeLocalInZone(
        editStart,
        displayTz.displayTimeZone,
      );
      const endIso = isoFromDatetimeLocalInZone(
        editEnd,
        displayTz.displayTimeZone,
      );
      if (!startIso || !endIso) {
        setBusy(null);
        setMessage("Start and end must be valid times.");
        return;
      }
      patchBody = {
        summary: editSummaryRef.current?.value ?? "",
        start: startIso,
        end: endIso,
      };
    }

    const res = await fetch(
      `/api/calendar/events/${encodeURIComponent(editOpen.id)}?calendarId=${encodeURIComponent(eventCalendarId)}`,
      {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patchBody),
      },
    );
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Could not update event");
      return;
    }
    closeEventModal();
    setMessage("Event updated.");
    await fetchBoard();
  }

  async function deleteEdit() {
    if (!editOpen?.id) return;
    const eventCalendarId =
      editOpen.sourceCalendarId ?? selectedCalendarId;
    if (eventCalendarId === "__all__") {
      setMessage("Unable to determine event calendar. Please refresh and try again.");
      return;
    }
    setBusy("delete");
    setMessage(null);
    const res = await fetch(
      `/api/calendar/events/${encodeURIComponent(editOpen.id)}?calendarId=${encodeURIComponent(eventCalendarId)}`,
      {
        method: "DELETE",
      },
    );
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Could not delete event");
      return;
    }
    closeEventModal();
    setMessage("Event deleted.");
    await fetchBoard();
  }

  async function toggleArea(id: string, on: boolean) {
    setBusy(`hue-${id}`);
    const res = await fetch(`/api/hue/areas/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ on }),
    });
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Hue request failed");
      return;
    }
    await fetchBoard();
  }

  async function applyHueTheme(id: string, theme: HueThemeKey) {
    setBusy(`hue-theme-${id}`);
    const res = await fetch(`/api/hue/areas/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ theme }),
    });
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Hue request failed");
      return;
    }
    await fetchBoard();
  }

  async function applyHueBrightness(id: string, brightness: number) {
    setBusy(`hue-bri-${id}`);
    const res = await fetch(`/api/hue/areas/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ brightness }),
    });
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Hue request failed");
      return;
    }
    await fetchBoard();
  }

  async function pairHue() {
    setBusy("pair");
    setMessage(null);
    const res = await fetch("/api/hue/pair", { method: "POST" });
    setBusy(null);
    const j = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      error?: string;
      hint?: string;
      bridgeIp?: string;
    };
    if (!res.ok) {
      setMessage([j.error, j.hint].filter(Boolean).join(" — "));
      return;
    }
    setMessage(
      j.bridgeIp
        ? `Hue bridge paired at ${j.bridgeIp}. Lights should appear shortly.`
        : "Hue bridge paired. Lights should appear shortly.",
    );
    await fetchBoard();
  }

  async function rediscoverHue() {
    setBusy("hue-rediscover");
    setMessage(null);
    const res = await fetch("/api/hue/rediscover", { method: "POST" });
    setBusy(null);
    const j = (await res.json().catch(() => ({}))) as {
      ok?: boolean;
      bridgeIp?: string;
      error?: string;
      hint?: string;
    };
    if (!res.ok) {
      setMessage([j.error, j.hint].filter(Boolean).join(" — "));
      setHueError([j.error, j.hint].filter(Boolean).join(" — ") || "Could not find the Hue bridge");
      return;
    }
    setMessage(
      j.bridgeIp
        ? `Found Hue bridge at ${j.bridgeIp}.`
        : "Found Hue bridge.",
    );
    await fetchBoard();
  }

  async function linkPetlibro() {
    setBusy("petlibro-link");
    setMessage(null);
    const res = await fetch("/api/petlibro/auth/link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: petlibroLinkEmail.trim(),
        password: petlibroLinkPassword.trim(),
      }),
    });
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Petlibro link failed");
      return;
    }
    setPetlibroLinkPassword("");
    setMessage("Petlibro linked.");
    await fetchBoard();
  }

  async function unlinkPetlibro() {
    setBusy("petlibro-unlink");
    setMessage(null);
    const res = await fetch("/api/petlibro/auth/unlink", { method: "POST" });
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Petlibro unlink failed");
      return;
    }
    setPetlibro(null);
    setMessage("Petlibro unlinked.");
    await fetchBoard();
  }

  async function linkCatlink() {
    setBusy("catlink-link");
    setMessage(null);
    const res = await fetch("/api/catlink/auth/link", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        phone: catlinkLinkPhone.trim(),
        password: catlinkLinkPassword.trim(),
      }),
    });
    setBusy(null);
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setMessage(j.error ?? "Could not link Catlink");
      return;
    }
    setCatlinkLinkPassword("");
    setMessage("Catlink linked.");
    await fetchBoard();
  }

  async function unlinkCatlink() {
    setBusy("catlink-unlink");
    setMessage(null);
    const res = await fetch("/api/catlink/auth/unlink", { method: "POST" });
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Could not unlink Catlink");
      return;
    }
    setMessage("Catlink unlinked.");
    await fetchBoard();
  }

  async function catlinkControl(action: CatlinkAction) {
    setBusy(`catlink-${action}`);
    setMessage(null);
    const res = await fetch("/api/catlink/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    setBusy(null);
    const j = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      setMessage(j.error ?? "Catlink action failed");
      return;
    }
    await fetchBoard();
  }

  async function logoutGoogle() {
    await fetch("/api/auth/logout", { method: "POST" });
    clearCalendarExplicitChoice();
    setMessage("Disconnected Google.");
    await fetchBoard();
  }

  async function disconnectSpotify() {
    setBusy("spotify-disconnect");
    setMessage(null);
    const res = await fetch("/api/auth/spotify/logout", { method: "POST" });
    setBusy(null);
    if (!res.ok) {
      const j = (await res.json().catch(() => ({}))) as { error?: string };
      setMessage(j.error ?? "Could not disconnect Spotify");
      return;
    }
    setMessage("Disconnected Spotify.");
    await fetchBoard();
  }

  async function spotifyControl(
    action:
      | "play"
      | "pause"
      | "next"
      | "previous"
      | "set_volume"
      | "set_device"
      | "seek"
      | "play_track"
      | "play_context"
      | "queue_track",
    extra?: Record<string, unknown>,
  ): Promise<boolean> {
    setSpotifyNotice(null);
    const requestedDeviceId =
      typeof extra?.deviceId === "string" && extra.deviceId.trim()
        ? extra.deviceId
        : null;
    const requestedDeviceIsSelectable = requestedDeviceId
      ? requestedDeviceId === spotifySdkDeviceId || spotifyLiveDeviceIds.has(requestedDeviceId)
      : true;
    if (bodyActionNeedsLiveDevice(action) && requestedDeviceId && !requestedDeviceIsSelectable) {
      setSpotifyNotice(
        "Selected device is not currently online in Spotify. Open Spotify on that device first, then refresh devices.",
      );
      return false;
    }
    const intendedDeviceId = requestedDeviceId || spotifyEffectiveDeviceId || null;
    if (
      (action === "play" || action === "play_track" || action === "play_context") &&
      spotifySdkReady &&
      intendedDeviceId === spotifySdkDeviceId
    ) {
      try {
        await spotifyPlayerRef.current?.activateElement?.();
      } catch {
        // Ignore and continue with API controls.
      }
    }
    if (
      (action === "play" ||
        action === "play_track" ||
        action === "play_context" ||
        action === "queue_track") &&
      !spotifyEffectiveDeviceId &&
      !spotifySdkDeviceId &&
      !extra?.deviceId
    ) {
      const msg =
        "No active Spotify device. Select a Spotify Connect device, then try again.";
      setDismissedAlertSignature(null);
      setMessage(msg);
      setSpotifyNotice(msg);
      return false;
    }
    setBusy(`spotify-${action}`);
    setMessage(null);
    const payload: Record<string, unknown> = { action, ...(extra ?? {}) };
    if (
      typeof payload.deviceId === "string" &&
      payload.deviceId &&
      payload.deviceId !== spotifySdkDeviceId &&
      !spotifyLiveDeviceIds.has(payload.deviceId)
    ) {
      delete payload.deviceId;
    }
    if (
      (action === "play_track" || action === "play_context" || action === "queue_track") &&
      !payload.deviceId
    ) {
      const fallbackDevice = spotifyEffectiveDeviceId || spotifySdkDeviceId;
      if (fallbackDevice) payload.deviceId = fallbackDevice;
    }
    const res = await fetch("/api/spotify/control", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    setBusy(null);
    const j = (await res.json().catch(() => ({}))) as {
      error?: string;
      warning?: string;
      detail?: { error?: { message?: string; reason?: string } | string };
    };
    if (!res.ok) {
      const detail =
        typeof j.detail?.error === "string"
          ? j.detail.error
          : j.detail?.error?.reason || j.detail?.error?.message;
      setDismissedAlertSignature(null);
      const combined = [j.error, detail].filter(Boolean).join(" — ");
      const mapped = spotifyUserFacingError(combined || j.error || "Spotify action failed");
      const msg = mapped.includes("NO_ACTIVE_DEVICE")
        ? "Spotify has no active device yet. Select a Spotify Connect device, then retry."
        : mapped || "Spotify action failed";
      setMessage(msg);
      setSpotifyNotice(msg);
      return false;
    }
    if (j.warning) {
      setDismissedAlertSignature(null);
      setMessage(j.warning);
      setSpotifyNotice(j.warning);
    }
    await fetchBoard();
    if (action === "play_track" || action === "play_context" || action === "play") {
      const probe = await fetch("/api/spotify/now-playing");
      if (probe.ok) {
        const data = (await probe.json()) as { playback?: { is_playing?: boolean } | null };
        if (!data.playback?.is_playing) {
          const msg =
            "Command sent, but Spotify is still not playing. Activate target device in Spotify app, then try again.";
          setDismissedAlertSignature(null);
          setMessage(msg);
          setSpotifyNotice(msg);
          return false;
        }
      }
    }
    return true;
  }

  function bodyActionNeedsLiveDevice(
    action:
      | "play"
      | "pause"
      | "next"
      | "previous"
      | "set_volume"
      | "set_device"
      | "seek"
      | "play_track"
      | "play_context"
      | "queue_track",
  ): boolean {
    return action === "set_device" || action === "play" || action === "play_track" || action === "play_context" || action === "queue_track";
  }

  async function adjustSpotifyVolume(delta: number) {
    const device = spotifyDevices.find((d) => d.is_active) ?? spotifyPlayback?.device;
    if (!device) return;
    const confirmed = Math.round(device.volume_percent ?? 0);
    const current = spotifyVolumePending ?? confirmed;
    const next = Math.max(0, Math.min(100, current + delta));
    if (next === confirmed && spotifyVolumePending === null) return;
    setSpotifyVolumePending(next);
    const ok = await spotifyControl("set_volume", { volumePercent: next });
    if (!ok) setSpotifyVolumePending(null);
  }

  function spotifyContextUri(
    kind: "album" | "playlist",
    id?: string,
    uri?: string,
  ): string | undefined {
    const cleanId = (id ?? "").trim();
    if (cleanId) return `spotify:${kind}:${cleanId}`;
    const cleanUri = (uri ?? "").trim();
    return cleanUri || undefined;
  }

  const searchSpotify = useCallback(async (queryOverride?: string) => {
    const q = (queryOverride ?? spotifyQuery).trim();
    if (!q) {
      setSpotifySearchResults({ tracks: [], albums: [], playlists: [] });
      setSpotifySearching(false);
      return;
    }
    const seq = ++spotifySearchSeq.current;
    setSpotifySearching(true);
    try {
      const res = await fetch(
        `/api/spotify/search?q=${encodeURIComponent(q)}&limit=8`,
      );
      if (seq !== spotifySearchSeq.current) return;
      if (!res.ok) {
        const j = (await res.json().catch(() => ({}))) as {
          error?: string;
          detail?: { error?: { message?: string; reason?: string } | string };
        };
        const detail =
          typeof j.detail?.error === "string"
            ? j.detail.error
            : j.detail?.error?.reason || j.detail?.error?.message;
        const msg = [j.error, detail].filter(Boolean).join(" — ") || "Spotify search failed";
        setMessage(msg);
        setSpotifyNotice(msg);
        return;
      }
      const data = (await res.json()) as {
        tracks?: SpotifySearchTrack[];
        albums?: SpotifySearchAlbum[];
        playlists?: SpotifySearchPlaylist[];
      };
      if (seq !== spotifySearchSeq.current) return;
      const next = {
        tracks: data.tracks ?? [],
        albums: data.albums ?? [],
        playlists: data.playlists ?? [],
      };
      setSpotifySearchResults(next);
      setSpotifyResultTab("results");
    } finally {
      if (seq === spotifySearchSeq.current) {
        setSpotifySearching(false);
      }
    }
  }, [spotifyQuery]);

  useEffect(() => {
    if (!spotifyPickOpen) return;
    const q = spotifyQuery.trim();
    if (q.length < 1) {
      spotifySearchSeq.current += 1;
      queueMicrotask(() => {
        setSpotifySearching(false);
        setSpotifySearchResults({ tracks: [], albums: [], playlists: [] });
      });
      return;
    }
    queueMicrotask(() => setSpotifyResultTab("results"));
    const id = window.setTimeout(() => void searchSpotify(), 420);
    return () => window.clearTimeout(id);
  }, [spotifyPickOpen, spotifyQuery, searchSpotify]);

  useEffect(() => {
    if (!spotifyPickOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setSpotifyPickOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spotifyPickOpen]);

  useEffect(() => {
    if (!spotifyPickOpen) return;
    queueMicrotask(() => spotifyPickInputRef.current?.focus());
  }, [spotifyPickOpen]);

  useEffect(() => {
    if (!spotifyPickOpen) return;
    if (spotifyResultTab !== "recent") return;
    queueMicrotask(() => {
      void refreshSpotifyAccountRecent();
    });
  }, [spotifyPickOpen, spotifyResultTab, refreshSpotifyAccountRecent]);

  useEffect(() => {
    if (!spotifyPickOpen) return;
    if (spotifyResultTab !== "featured") return;
    if (spotifyFeaturedPlaylists.length > 0) return;
    queueMicrotask(() => {
      void refreshSpotifyFeatured();
    });
  }, [spotifyPickOpen, spotifyResultTab, spotifyFeaturedPlaylists.length, refreshSpotifyFeatured]);

  async function refreshSpotifyDevices() {
    setBusy("spotify-refresh-devices");
    setSpotifyNotice(null);
    try {
      const res = await fetch("/api/spotify/devices");
      if (res.ok) {
        const data = (await res.json()) as { devices?: SpotifyDevice[] };
        const latest = data.devices ?? [];
        setSpotifyDevices(latest);
        setSpotifyKnownDevices((prev) => mergeSpotifyDevices(latest, prev));
        if (latest.length === 0) {
          setSpotifyNotice(
            "No Spotify device yet. Open Spotify on your phone, choose a speaker/device there, then tap Refresh devices again.",
          );
        }
      } else if (res.status === 401) {
        await fetchBoard();
      } else {
        const j = (await res.json().catch(() => ({}))) as { error?: string };
        const notice = spotifyPollErrorNotice(j.error);
        setSpotifyNotice(notice || SPOTIFY_UNREACHABLE_NOTICE);
      }
    } catch {
      setSpotifyNotice(SPOTIFY_UNREACHABLE_NOTICE);
    }
    setBusy(null);
  }

  function goCalendarPreviousMonth() {
    setRangeKeys((prev) => shiftCalendarRangeByMonth(prev, -1));
  }

  function goCalendarNextMonth() {
    setRangeKeys((prev) => shiftCalendarRangeByMonth(prev, 1));
  }

  function goCalendarTodayWeeks() {
    setRangeKeys(
      defaultCalendarRangeKeys(
        DEFAULT_HOME_CALENDAR_WEEKS,
        displayTz.displayTimeZone,
      ),
    );
  }

  const current = weather?.current as
    | { temperatureF?: number; humidity?: number; code?: number; windMph?: number }
    | undefined;
  const daily = weather?.daily as DailyForecast[] | undefined;
  const calendarDailyForecast = useMemo(
    () => dailyForecastByDate(daily),
    [daily],
  );
  const hourlyNext18 = weather?.hourlyNext18 as WeatherHourlyPoint[] | undefined;
  const weatherSunByDate = weather?.sunByDate as Record<string, SunTimes> | undefined;
  const todayForecast =
    calendarDailyForecast[todayDateKey] ?? daily?.[0];
  const catlinkCatName =
    typeof catlink?.catName === "string" && catlink.catName ? catlink.catName : null;
  const catlinkCatWeightKg =
    typeof catlink?.catWeightKg === "number" ? catlink.catWeightKg : null;
  const catlinkPeeToday =
    typeof catlink?.peeCountToday === "number" ? Math.round(catlink.peeCountToday) : null;
  const catlinkPoopToday =
    typeof catlink?.poopCountToday === "number" ? Math.round(catlink.poopCountToday) : null;
  const catlinkWasteBinFull =
    typeof catlink?.wasteBinFull === "boolean" ? catlink.wasteBinFull : null;
  const catlinkWasteBinStatusLabel =
    typeof catlink?.wasteBinStatusLabel === "string" && catlink.wasteBinStatusLabel
      ? catlink.wasteBinStatusLabel
      : null;
  const petlibroFoodAmount =
    typeof petlibro?.totalFoodAmountToday === "number"
      ? petlibro.totalFoodAmountToday
      : null;
  const petlibroFoodUnit =
    typeof petlibro?.totalFoodUnit === "string" && petlibro.totalFoodUnit
      ? petlibro.totalFoodUnit
      : "cups";
  const petlibroWaterMl =
    typeof petlibro?.totalWaterMlToday === "number" ? petlibro.totalWaterMlToday : null;
  const petlibroWaterTimes =
    typeof petlibro?.totalWaterTimesToday === "number"
      ? petlibro.totalWaterTimesToday
      : null;
  const petlibroDevices = Array.isArray(petlibro?.devices) ? petlibro.devices : [];
  const petlibroCollapsedLabel =
    petlibroFoodAmount !== null
      ? `${petlibroFoodAmount}${petlibroFoodUnit === "cups" ? "c" : ""}`
      : petlibroWaterMl !== null
        ? `${Math.round(petlibroWaterMl)}ml`
        : "PET";
  const spotifyTrack = spotifyPlayback?.item;
  const spotifyArtist = spotifyTrack?.artists?.map((a) => a.name).filter(Boolean).join(", ");
  const spotifyActiveDevice =
    spotifyDevices.find((d) => d.is_active) ?? spotifyPlayback?.device ?? null;
  const spotifyVolumeConfirmed = Math.round(spotifyActiveDevice?.volume_percent ?? 0);
  const spotifyVolumeDisplay = spotifyVolumePending ?? spotifyVolumeConfirmed;
  const spotifyVolumeIsPending = spotifyVolumePending !== null;
  const spotifyVolumeBusy = busy === "spotify-set_volume";
  const spotifyEffectiveDeviceId =
    spotifySelectedDeviceId || spotifyActiveDevice?.id || spotifySdkDeviceId || "";
  const spotifySdkInDeviceList = Boolean(
    spotifySdkDeviceId && spotifyDevices.some((d) => d.id === spotifySdkDeviceId),
  );
  const spotifyCover = spotifyTrack?.album?.images?.[0]?.url;
  const hueAnyOn = hueAnyLightOn || areas.some((a) => a.on);
  const indoorTitleTempF = useMemo(() => {
    const direct = indoorClimate?.temperatureF;
    if (direct != null && Number.isFinite(direct)) return direct;
    const hist = indoorClimate?.history;
    if (!hist?.length) return null;
    for (let i = hist.length - 1; i >= 0; i--) {
      const t = hist[i]?.temperatureF;
      if (t != null && Number.isFinite(t)) return t;
    }
    return null;
  }, [indoorClimate]);
  const pinnedHueAreas = useMemo(() => {
    const byName = new Map(
      areas.map((a) => [a.name.trim().toLowerCase(), a] as const),
    );
    const ordered = HUE_PINNED_ORDER.map((name) => byName.get(name)).filter(
      (x): x is HueArea => Boolean(x),
    );
    return ordered;
  }, [areas]);
  const pinnedHueIds = useMemo(() => new Set(pinnedHueAreas.map((a) => a.id)), [pinnedHueAreas]);
  const otherHueAreas = useMemo(
    () =>
      areas
        .filter((a) => !pinnedHueIds.has(a.id))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [areas, pinnedHueIds],
  );
  const spotifyLiveDeviceIds = new Set(
    spotifyDevices.map((d) => d.id).filter((id): id is string => Boolean(id)),
  );
  const spotifyDeviceOptions = useMemo(() => {
    const live = mergeSpotifyDevices(spotifyDevices, []);
    if (live.length > 0) return live;
    return mergeSpotifyDevices(spotifyKnownDevices, []).slice(0, 8);
  }, [spotifyDevices, spotifyKnownDevices]);
  const spotifyIsPlaying = Boolean(spotifyPlayback?.is_playing);
  const spotifyDurationMs = Math.max(0, Number(spotifyTrack?.duration_ms ?? 0));
  const todayAllDayStrip = useMemo(() => {
    const today = new Date();
    return todayEvents
      .map((ev) => {
        const b = getEventBounds(ev);
        if (!b || b.kind !== "allday") return null;
        if (!eventOverlapsLocalDay(ev, today)) return null;
        return {
          kind: "allday" as const,
          key: ev.id ?? `allday-${b.startKey}-${ev.summary ?? "event"}`,
          summary: ev.summary || "(no title)",
          event: ev,
        };
      })
      .filter(
        (x): x is {
          kind: "allday";
          key: string;
          summary: string;
          event: CalendarEvent;
        } => Boolean(x),
      );
  }, [todayEvents]);

  const todayTimedStrip = useMemo(() => {
    const today = new Date();
    const tz = displayTz.displayTimeZone;
    const fmt = (d: Date) => formatTimeInZone(d, tz);
    return todayEvents
      .map((ev) => {
        const bounds = todaySnapshotTimedBounds(ev, today, tz);
        if (!bounds) return null;
        return {
          kind: "timed" as const,
          key: ev.id ?? `${ev.summary ?? "event"}-${bounds.start.toISOString()}`,
          startMs: bounds.start.getTime(),
          startLabel: fmt(bounds.start),
          endLabel: fmt(bounds.end),
          summary: ev.summary || "(no title)",
          event: ev,
        };
      })
      .filter(
        (x): x is {
          kind: "timed";
          key: string;
          startMs: number;
          startLabel: string;
          endLabel: string;
          summary: string;
          event: CalendarEvent;
        } => Boolean(x),
      )
      .sort((a, b) => a.startMs - b.startMs)
      .slice(0, 20);
  }, [todayEvents, displayTz.displayTimeZone]);
  const todayAllDayGlance = todayAllDayStrip.slice(0, 3);
  const todayTimedGlance = todayTimedStrip;
  const todayHiddenCount = Math.max(
    0,
    todayAllDayStrip.length - todayAllDayGlance.length,
  );

  // Parked (AI / Settings): keep hooks state, skip reconciling the widget DOM.
  if (!visible) return null;

  return (
    <>
    <div
      className={`flex h-full max-h-full min-h-0 flex-col overflow-hidden bg-gradient-to-b from-slate-950 via-slate-900 to-slate-950 text-base text-slate-100 sm:text-lg ${
        // Keep color when the waste bin needs attention so the red blink reads clearly.
        // Isolated greyscale layer (see .fb-board-night-greyscale) so nav/Oneko
        // outside this surface are not pulled into the filter paint.
        nightModeEnabled && nightGreyscale && !catlinkWasteBinFull
          ? "fb-board-night-greyscale"
          : ""
      }`}
    >
      <div className="box-border flex min-h-0 w-full min-w-0 flex-1 flex-col gap-2 overflow-hidden px-2 py-2 sm:gap-3 sm:px-4 sm:py-3 md:gap-4 lg:px-6 lg:py-4 xl:px-8 xl:py-5 2xl:px-10">
        {showBanner ? (
          <div className="flex shrink-0 items-start gap-2 rounded-xl border border-slate-800 bg-slate-900/70 py-2 pl-3 pr-2 text-base text-slate-100 sm:text-lg">
            <p className="min-w-0 flex-1 pt-0.5 leading-snug">{alertText}</p>
            <button
              type="button"
              className="shrink-0 rounded-md p-1.5 text-slate-400 hover:bg-slate-700/80 hover:text-white"
              aria-label="Dismiss notification"
              onClick={dismissAlertBanner}
            >
              <span className="block text-lg leading-none" aria-hidden>
                ×
              </span>
            </button>
          </div>
        ) : null}

        <div
          className={
            widgetsExpanded
              ? "relative min-h-0 min-w-0 flex-1 overflow-hidden"
              : "board-scrollbar grid min-h-0 min-w-0 flex-1 grid-cols-1 gap-3 overflow-x-hidden overflow-y-auto sm:gap-4 lg:h-full lg:grid-cols-[minmax(0,1fr)_auto_18rem] lg:grid-rows-[minmax(0,1fr)] lg:gap-0 lg:overflow-hidden xl:grid-cols-[minmax(0,1fr)_auto_23rem] 2xl:grid-cols-[minmax(0,1fr)_auto_28rem]"
          }
        >
          {!widgetsExpanded ? (
          <section
            className={`${
              mobilePane === "home" ? "hidden md:flex" : "flex"
            } h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 shadow-lg shadow-slate-950/40 sm:rounded-2xl sm:p-3 md:p-4 lg:mr-2 xl:mr-2.5`}
          >
            {/* Mobile-only compact Agenda / Grid toggle + New button */}
            {status?.googleLinked ? (
              <div className="mb-2 flex shrink-0 items-center justify-between gap-2 md:hidden">
                <div
                  role="tablist"
                  aria-label="Calendar view"
                  className="inline-flex rounded-lg border border-slate-800 bg-slate-950/70 p-0.5"
                >
                  {(
                    [
                      { id: "agenda" as const, label: "Agenda" },
                      { id: "grid" as const, label: "3-Week" },
                    ] as const
                  ).map(({ id, label }) => {
                    const active = mobileCalendarView === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => {
                          setAgendaFocusDayKey(null);
                          setMobileCalendarView(id);
                        }}
                        className={`rounded-md px-3 py-1 text-xs font-semibold transition-colors ${
                          active
                            ? "bg-slate-800 text-white"
                            : "text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  disabled={selectedCalendarId === "__all__"}
                  onClick={() => openNewEventModal()}
                  className="rounded-md bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  + New event
                </button>
              </div>
            ) : null}

            <div
              className={`${
                status?.googleLinked
                  ? mobileCalendarView === "agenda" && calendarView === "agenda"
                    ? "hidden"
                    : mobileCalendarView === "agenda"
                      ? "hidden md:flex"
                      : calendarView === "agenda"
                        ? "flex md:hidden"
                        : "flex"
                  : "flex"
              } mb-3 min-w-0 shrink-0 items-start gap-3 rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-3 sm:mb-4 sm:gap-4 sm:px-4 sm:py-3.5`}
            >
              <span className="shrink-0 pt-1 text-lg font-bold tracking-tight text-white sm:text-xl">
                Today
              </span>
              <div className="min-w-0 flex-1">
                {todayAllDayStrip.length === 0 && todayTimedStrip.length === 0 ? (
                  <span className="pt-1 text-base text-slate-500 sm:text-lg">
                    No events 8am–9pm
                  </span>
                ) : (
                  <div className="flex flex-wrap gap-2 sm:gap-2.5">
                    {todayAllDayGlance.map((item) => {
                      const wx = lookupEventDayWeather(item.event, todayDateKey);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => openEventDetail(item.event)}
                          className={`inline-flex max-w-full items-center gap-2 rounded-lg px-3 py-2 text-left shadow-sm hover:brightness-110 sm:max-w-[22rem] sm:px-3.5 sm:py-2.5 ${eventBarClass(item.summary)}`}
                          title={wx?.label ? `${item.summary} · ${wx.label}` : item.summary}
                        >
                          <span className="shrink-0 text-sm font-bold uppercase tracking-wide opacity-90 sm:text-base">
                            All day
                          </span>
                          <span className="min-w-0 flex-1 truncate text-base font-semibold sm:text-lg">
                            {item.summary}
                          </span>
                          {wx ? (
                            <WeatherIcon
                              code={wx.code}
                              className="h-5 w-5 shrink-0 opacity-95 sm:h-6 sm:w-6"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                    {todayTimedGlance.map((item) => {
                      const wx = lookupEventDayWeather(item.event, todayDateKey);
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => openEventDetail(item.event)}
                          className={`inline-flex max-w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left shadow-sm hover:brightness-110 sm:max-w-[26rem] sm:px-3.5 sm:py-2.5 ${eventBarClass(item.summary)}`}
                          title={
                            wx?.label
                              ? `${item.startLabel}–${item.endLabel} ${item.summary} · ${wx.label}`
                              : `${item.startLabel}–${item.endLabel} ${item.summary}`
                          }
                        >
                          <span className="shrink-0 text-base font-bold tabular-nums sm:text-lg">
                            {item.startLabel}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-base font-semibold sm:text-lg">
                            {item.summary}
                          </span>
                          {wx ? (
                            <WeatherIcon
                              code={wx.code}
                              className="h-5 w-5 shrink-0 opacity-95 sm:h-6 sm:w-6"
                            />
                          ) : null}
                        </button>
                      );
                    })}
                    {todayHiddenCount > 0 ? (
                      <button
                        type="button"
                        onClick={() => openAgendaForDay(todayDateKey)}
                        className="inline-flex items-center rounded-lg border border-slate-500 bg-slate-800 px-3 py-2 text-base font-medium text-slate-200 hover:bg-slate-700 sm:text-lg"
                        aria-label={`Show ${todayHiddenCount} more all-day events`}
                      >
                        +{todayHiddenCount} more
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            </div>
            {status === null ? null : !status.googleConfigured ? (
              <p className="mt-4 text-base text-slate-400 sm:text-lg">
                Calendar isn&apos;t connected on this server yet.
              </p>
            ) : null}
            {status !== null && status.googleConfigured && !status.googleLinked ? (
              <div className="mt-3">
                <a
                  className="inline-flex rounded-md bg-white px-5 py-2.5 text-base font-medium text-slate-900 hover:bg-slate-100 sm:text-lg"
                  href="/api/auth/google"
                >
                  Link Google
                </a>
              </div>
            ) : null}

            {status?.googleLinked ? (
              <>
                <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden pt-1 sm:pt-3">
                  {weekStarts.length === 0 ? (
                    <p className="text-base text-slate-400 sm:text-lg">
                      No weeks in this range.
                    </p>
                  ) : (
                    <>
                      {mobileCalendarView === "agenda" ? (
                        <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col md:hidden">
                          <MobileCalendarAgenda
                            weekStarts={weekStarts}
                            events={events}
                            dailyForecastByDate={
                              status?.weatherConfigured
                                ? calendarDailyForecast
                                : undefined
                            }
                            eventDayWeather={lookupEventDayWeather}
                            showCalendarSource={selectedCalendarId === "__all__"}
                            canCreateEvent={selectedCalendarId !== "__all__"}
                            timeZone={displayTz.displayTimeZone}
                            onSelectEvent={openEventDetail}
                            onCreateOnDay={openNewEventModal}
                            focusDayKey={agendaFocusDayKey}
                          />
                        </div>
                      ) : null}
                      <div
                        ref={calendarScrollRef}
                        className={`board-scrollbar h-full min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto ${
                          mobileCalendarView === "agenda"
                            ? calendarView === "agenda"
                              ? "hidden"
                              : "hidden md:flex"
                            : calendarView === "agenda"
                              ? "flex md:hidden"
                              : "flex"
                        }`}
                      >
                        <CompactCalendarGrid
                          weekStarts={weekStarts}
                          events={events}
                          dailyForecastByDate={
                            status?.weatherConfigured
                              ? calendarDailyForecast
                              : undefined
                          }
                          eventDayWeather={lookupEventDayWeather}
                          showCalendarSource={selectedCalendarId === "__all__"}
                          comfortable={calendarComfortable}
                          timeZone={displayTz.displayTimeZone}
                          todayKey={todayDateKey}
                          onSelectEvent={openEventDetail}
                          onDoubleClickDay={openNewEventModal}
                          onOpenDayOverflow={openAgendaForDay}
                        />
                      </div>
                      {calendarView === "agenda" ? (
                        <div className="hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden md:flex">
                          <CompactCalendarAgenda
                            weekStarts={weekStarts}
                            events={events}
                            dailyForecastByDate={
                              status?.weatherConfigured
                                ? calendarDailyForecast
                                : undefined
                            }
                            showCalendarSource={selectedCalendarId === "__all__"}
                            comfortable={calendarComfortable}
                            timeZone={displayTz.displayTimeZone}
                            todayKey={todayDateKey}
                            scrollRef={calendarAgendaScrollRef}
                            onSelectEvent={openEventDetail}
                            onDoubleClickDay={openNewEventModal}
                            focusDayKey={agendaFocusDayKey}
                          />
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
                <div className="mt-2 flex shrink-0 flex-wrap items-center gap-2 border-t border-slate-800 pt-2.5 sm:mt-3 sm:pt-3">
                  <label className="flex items-center gap-2 rounded-lg border border-slate-800 bg-slate-950/50 px-2.5 py-1.5 text-sm text-slate-400 sm:text-base">
                    Calendar
                    <select
                      className="rounded bg-transparent px-1.5 py-1 text-base text-slate-100 outline-none sm:text-base"
                      value={selectedCalendarId}
                      onChange={(e) => {
                        markCalendarExplicitlyChosen();
                        setSelectedCalendarId(e.target.value);
                      }}
                    >
                      <option value="__all__">All calendars</option>
                      {calendars.length === 0 ? (
                        <option value="primary">primary</option>
                      ) : (
                        calendars.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.summary}
                          </option>
                        ))
                      )}
                    </select>
                  </label>
                  <button
                    type="button"
                    disabled={selectedCalendarId === "__all__"}
                    className="hidden rounded-md bg-sky-600 px-4 py-2 text-base font-medium text-white hover:bg-sky-500 disabled:cursor-not-allowed disabled:opacity-50 md:inline-flex sm:px-5 sm:py-2.5 sm:text-lg"
                    onClick={() => openNewEventModal()}
                  >
                    New event
                  </button>
                  <div
                    className="hidden items-center overflow-hidden rounded-md border border-slate-800 md:flex"
                    role="group"
                    aria-label="Calendar view"
                  >
                    {(["grid", "agenda"] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={calendarView === v}
                        className={`px-3 py-1.5 text-sm capitalize sm:text-base ${
                          calendarView === v
                            ? "bg-slate-800 font-medium text-white"
                            : "text-slate-400 hover:bg-slate-800/80 hover:text-slate-100"
                        }`}
                        onClick={() => {
                          setAgendaFocusDayKey(null);
                          chooseCalendarView(v);
                        }}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1 sm:gap-1.5">
                    <button
                      type="button"
                      className="rounded-md px-2.5 py-1.5 text-sm text-slate-400 hover:bg-slate-800/80 hover:text-slate-100 sm:px-3 sm:text-base"
                      onClick={() => goCalendarPreviousMonth()}
                    >
                      Prev
                    </button>
                    <button
                      type="button"
                      className="rounded-md px-2.5 py-1.5 text-sm text-slate-400 hover:bg-slate-800/80 hover:text-slate-100 sm:px-3 sm:text-base"
                      onClick={() => goCalendarNextMonth()}
                    >
                      Next
                    </button>
                    <button
                      type="button"
                      className="rounded-md px-2.5 py-1.5 text-sm text-slate-400 hover:bg-slate-800/80 hover:text-slate-100 sm:px-3 sm:text-base"
                      onClick={() => goCalendarTodayWeeks()}
                    >
                      Today
                    </button>
                    <button
                      type="button"
                      className="rounded-md px-2.5 py-1.5 text-sm text-slate-400 hover:bg-slate-800/80 hover:text-slate-100 sm:px-3 sm:text-base"
                      onClick={() => void fetchBoard()}
                    >
                      Refresh
                    </button>
                  </div>
                  <button
                    type="button"
                    className="ml-auto rounded-md px-2.5 py-1.5 text-sm text-slate-500 hover:bg-slate-800/60 hover:text-rose-200 sm:text-base"
                    onClick={() => void logoutGoogle()}
                  >
                    Disconnect
                  </button>
                </div>
              </>
            ) : null}
          </section>
          ) : null}

          {!widgetsExpanded ? (
            <div className="relative z-30 hidden items-center justify-center lg:flex">
              <div
                className="pointer-events-none absolute inset-y-8 w-px bg-gradient-to-b from-transparent via-slate-700/70 to-transparent"
                aria-hidden
              />
              <WidgetsExpandToggle
                variant="rail"
                expanded={false}
                onToggle={() => setWidgetsExpanded(true)}
                className="relative shrink-0"
              />
            </div>
          ) : null}

          <div
            ref={widgetsScrollRef}
            className={
              widgetsExpanded
                ? "board-scrollbar absolute inset-0 z-20 flex min-h-0 min-w-0 flex-col gap-2 overflow-x-hidden overflow-y-auto overscroll-y-contain bg-slate-950 p-2 sm:gap-3 sm:p-3 lg:pl-12"
                : `board-scrollbar ${
                    mobilePane === "home" ? "flex" : "hidden md:flex"
                  } h-full max-h-full min-h-0 min-w-0 flex-col gap-3 overflow-x-hidden overflow-y-auto overscroll-y-contain pb-2 sm:gap-4 lg:ml-1`
            }
          >
            {widgetsExpanded ? (
              <div className="pointer-events-none absolute inset-y-0 left-0 z-30 hidden w-11 items-center justify-center lg:flex">
                <WidgetsExpandToggle
                  variant="rail"
                  expanded
                  onToggle={() => setWidgetsExpanded(false)}
                  className="pointer-events-auto shrink-0"
                />
              </div>
            ) : null}
            {navActionsSlot
              ? createPortal(
                  <div className="ml-auto flex items-center gap-2">
                    <WidgetsExpandToggle
                      variant="compact"
                      expanded={widgetsExpanded}
                      onToggle={() => setWidgetsExpanded((v) => !v)}
                      className="hidden h-9 md:inline-flex lg:hidden"
                    />
                    <button
                      type="button"
                      className={`${
                        mobilePane === "home" ? "inline-flex" : "hidden md:inline-flex"
                      } h-9 items-center justify-center gap-1.5 rounded-full border px-2.5 text-sm font-medium ${
                        widgetArrangeMode
                          ? "border-sky-500 bg-sky-600 text-white hover:bg-sky-500"
                          : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500 hover:text-white"
                      }`}
                      onClick={() =>
                        setWidgetArrangeMode((v) => {
                          trackUx("widget.arrange", { on: !v });
                          return !v;
                        })
                      }
                      aria-pressed={widgetArrangeMode}
                      aria-label={widgetArrangeMode ? "Done arranging" : "Arrange"}
                      title={widgetArrangeMode ? "Done arranging" : "Arrange"}
                    >
                      <svg
                        aria-hidden
                        viewBox="0 0 24 24"
                        className="h-4 w-4"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      >
                        <path d="M4 7h16M4 12h16M4 17h10" />
                        <circle cx="19" cy="17" r="2" fill="currentColor" stroke="none" />
                      </svg>
                      <span>{widgetArrangeMode ? "Done" : "Arrange"}</span>
                    </button>
                  </div>,
                  navActionsSlot,
                )
              : null}
            {(() => {
              const widgetNodes: Record<BoardWidgetKey, ReactNode> = {
              clock: (
                <ClockWidget
                  collapsed={collapsedWidgets.clock}
                  onToggleCollapse={() => toggleWidgetCollapse("clock")}
                  displayTimeZone={displayTz.displayTimeZone}
                  familyTimeZone={displayTz.familyTimeZone}
                  browserTimeZone={displayTz.browserTimeZone}
                  showTimeZoneSwitch={displayTz.showTimeZoneSwitch}
                  preferFamily={displayTz.preferFamily}
                  onPreferFamily={displayTz.setPreferFamily}
                  sunriseIso={sunriseToday}
                  sunsetIso={sunsetToday}
                  weatherTimeZone={weatherTimeZone}
                />
              ),
              weather: (
                <WeatherWidget
                  collapsed={collapsedWidgets.weather}
                  onToggleCollapse={() => toggleWidgetCollapse("weather")}
                  onRefresh={() => void fetchBoard()}
                  statusReady={status !== null}
                  configured={Boolean(status?.weatherConfigured)}
                  current={current}
                  todayForecast={todayForecast}
                  hourlyNext18={hourlyNext18}
                  sunByDate={weatherSunByDate}
                  weatherTimeZone={weatherTimeZone}
                />
              ),
              catlink: (
                <section
                  className={`min-w-0 shrink-0 overflow-hidden rounded-xl border bg-slate-900/60 p-3 shadow-lg sm:rounded-2xl sm:p-4 ${
                    catlinkWasteBinFull
                      ? "catlink-alert-ring border-red-500/80 shadow-red-950/40"
                      : "border-slate-800 shadow-slate-950/40"
                  }`}
                  aria-live={catlinkWasteBinFull ? "assertive" : undefined}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {collapsedWidgets.catlink ? (
                        <span
                          className={`${WIDGET_TITLE_ICON} relative flex items-center justify-center rounded-lg border text-xs font-semibold tabular-nums ${
                            catlinkWasteBinFull
                              ? "border-red-500/80 bg-red-950/70 text-red-100"
                              : "border-slate-700 bg-slate-950/70 text-white"
                          }`}
                        >
                          {catlinkWasteBinFull ? (
                            <span
                              className="catlink-alert-light absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full bg-red-500"
                              aria-hidden
                            />
                          ) : null}
                          {catlinkWasteBinFull
                            ? "!"
                            : catlinkCatWeightKg !== null
                              ? `${catlinkCatWeightKg.toFixed(1)}`
                              : "CAT"}
                        </span>
                      ) : null}
                      <h2 className="flex min-w-0 items-center gap-2 truncate text-xl font-medium text-white sm:text-2xl">
                        Catlink
                        {catlinkWasteBinFull && !collapsedWidgets.catlink ? (
                          <span
                            className="catlink-alert-light inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-red-500"
                            title="Waste bin full — change bag"
                            aria-label="Waste bin full"
                          />
                        ) : null}
                      </h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => void fetchBoard()}
                        aria-label="Refresh catlink"
                        title="Refresh catlink"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                          <path d="M21 3v6h-6" />
                        </svg>
                      </button>
                      {status?.catlinkLinked ? (
                        <button
                          type="button"
                          disabled={busy === "catlink-unlink"}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-rose-200 disabled:opacity-50"
                          onClick={() => void unlinkCatlink()}
                          aria-label="Unlink Catlink"
                          title="Unlink Catlink"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            className={`h-5 w-5 ${busy === "catlink-unlink" ? "animate-pulse" : ""}`}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <path d="M16 17l5-5-5-5" />
                            <path d="M21 12H9" />
                          </svg>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => toggleWidgetCollapse("catlink")}
                        aria-label={collapsedWidgets.catlink ? "Expand catlink" : "Collapse catlink"}
                        title={collapsedWidgets.catlink ? "Expand catlink" : "Collapse catlink"}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          {collapsedWidgets.catlink ? (
                            <path d="M6 15l6-6 6 6" />
                          ) : (
                            <path d="M6 9l6 6 6-6" />
                          )}
                        </svg>
                      </button>
                    </div>
                  </div>
                  {collapsedWidgets.catlink || status === null ? null : !status.catlinkConfigured ? (
                    <div className="mt-3 space-y-3">
                      <p className="text-base text-slate-300 sm:text-lg">
                        FamilyBoard uses CatLink&apos;s password API (same as Home Assistant). SMS
                        codes from the app cannot be used here.
                      </p>
                      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-400 sm:text-base">
                        <li>In the CatLink app: Account → Security → set a short password (8–12 letters/numbers).</li>
                        <li>Log out, then log back in with phone + password (not SMS) to confirm it works.</li>
                        <li>Log out again, then link below (CatLink allows only one active session).</li>
                      </ol>
                      <div className="space-y-2">
                        <input
                          type="tel"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white outline-none focus:border-sky-500"
                          placeholder="Phone (4244420566 or +1 424 442 0566)"
                          aria-label="Catlink phone number"
                          value={catlinkLinkPhone}
                          onChange={(e) => setCatlinkLinkPhone(e.currentTarget.value)}
                        />
                        <input
                          type="password"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white outline-none focus:border-sky-500"
                          placeholder="CatLink app password"
                          aria-label="Catlink password"
                          value={catlinkLinkPassword}
                          onChange={(e) => setCatlinkLinkPassword(e.currentTarget.value)}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy === "catlink-link"}
                        className="inline-flex rounded-md bg-sky-600 px-4 py-2 text-base font-medium text-white hover:bg-sky-500 disabled:opacity-50 sm:text-lg"
                        onClick={() => void linkCatlink()}
                      >
                        {busy === "catlink-link" ? "Linking…" : "Link Catlink"}
                      </button>
                      <p className="text-xs text-slate-500 sm:text-sm">
                        Link with the Catlink app phone and password.
                      </p>
                    </div>
                  ) : catlink ? (
                    <div className="mt-3 space-y-3">
                      {catlinkCatName ? (
                        <p className="text-sm text-slate-400 sm:text-base">{catlinkCatName}</p>
                      ) : null}
                      <div
                        className={`rounded-lg border px-3 py-2 text-sm sm:text-base ${
                          catlinkWasteBinFull
                            ? "border-red-500/70 bg-red-950/40"
                            : "border-slate-800 bg-slate-950/40"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs uppercase tracking-wide text-slate-500">Waste bin</p>
                          {catlinkWasteBinFull ? (
                            <span
                              className="catlink-alert-light h-3 w-3 shrink-0 rounded-full bg-red-500"
                              aria-hidden
                            />
                          ) : null}
                        </div>
                        <p
                          className={`mt-1 font-medium ${
                            catlinkWasteBinFull ? "text-red-100" : "text-slate-100"
                          }`}
                        >
                          {catlinkWasteBinStatusLabel ?? "—"}
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-sm sm:text-base">
                        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
                          <p className="text-xs uppercase tracking-wide text-slate-500">Weight</p>
                          <p className="mt-1 font-medium tabular-nums text-slate-100">
                            {catlinkCatWeightKg !== null
                              ? `${catlinkCatWeightKg.toFixed(1)} kg`
                              : "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
                          <p className="text-xs uppercase tracking-wide text-slate-500">Pee</p>
                          <p className="mt-1 font-medium tabular-nums text-slate-100">
                            {catlinkPeeToday !== null ? catlinkPeeToday : "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
                          <p className="text-xs uppercase tracking-wide text-slate-500">Poop</p>
                          <p className="mt-1 font-medium tabular-nums text-slate-100">
                            {catlinkPoopToday !== null ? catlinkPoopToday : "—"}
                          </p>
                        </div>
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        <button
                          type="button"
                          className="rounded-md border border-slate-700 px-2.5 py-2 text-sm text-slate-100 hover:border-slate-500 disabled:opacity-50"
                          disabled={busy === "catlink-clean_now"}
                          onClick={() => void catlinkControl("clean_now")}
                        >
                          {busy === "catlink-clean_now" ? "Working…" : "Clean"}
                        </button>
                        <button
                          type="button"
                          className="rounded-md border border-slate-700 px-2.5 py-2 text-sm text-slate-100 hover:border-slate-500 disabled:opacity-50"
                          disabled={busy === "catlink-refill_litter"}
                          onClick={() => void catlinkControl("refill_litter")}
                        >
                          {busy === "catlink-refill_litter" ? "Working…" : "Refill"}
                        </button>
                        <button
                          type="button"
                          className={`rounded-md border px-2.5 py-2 text-sm disabled:opacity-50 ${
                            catlinkWasteBinFull
                              ? "border-red-500/80 bg-red-600/90 font-semibold text-white hover:bg-red-500"
                              : "border-slate-700 text-slate-100 hover:border-slate-500"
                          }`}
                          disabled={busy === "catlink-change_bag"}
                          onClick={() => void catlinkControl("change_bag")}
                        >
                          {busy === "catlink-change_bag" ? "Working…" : "Change bag"}
                        </button>
                        <button
                          type="button"
                          className="rounded-md border border-slate-700 px-2.5 py-2 text-sm text-slate-100 hover:border-slate-500 disabled:opacity-50"
                          disabled={busy === "catlink-reset_bin"}
                          onClick={() => void catlinkControl("reset_bin")}
                        >
                          {busy === "catlink-reset_bin" ? "Working…" : "Reset"}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 text-base text-slate-400 sm:text-lg">Loading catlink…</p>
                  )}
                </section>
              ),
              petlibro: (
                <section className="min-w-0 shrink-0 overflow-hidden rounded-xl border border-slate-800 bg-slate-900/60 p-3 shadow-lg shadow-slate-950/40 sm:rounded-2xl sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {collapsedWidgets.petlibro ? (
                        <span
                          className={`${WIDGET_TITLE_ICON} flex items-center justify-center rounded-lg border border-slate-700 bg-slate-950/70 text-xs font-semibold tabular-nums text-white`}
                        >
                          {petlibroCollapsedLabel}
                        </span>
                      ) : null}
                      <h2 className="truncate text-xl font-medium text-white sm:text-2xl">
                        Petlibro
                      </h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => void fetchBoard()}
                        aria-label="Refresh petlibro"
                        title="Refresh petlibro"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                          <path d="M21 3v6h-6" />
                        </svg>
                      </button>
                      {status?.petlibroLinked ? (
                        <button
                          type="button"
                          disabled={busy === "petlibro-unlink"}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-rose-200 disabled:opacity-50"
                          onClick={() => void unlinkPetlibro()}
                          aria-label="Unlink Petlibro"
                          title="Unlink Petlibro"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            className={`h-5 w-5 ${busy === "petlibro-unlink" ? "animate-pulse" : ""}`}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <path d="M16 17l5-5-5-5" />
                            <path d="M21 12H9" />
                          </svg>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => toggleWidgetCollapse("petlibro")}
                        aria-label={
                          collapsedWidgets.petlibro ? "Expand petlibro" : "Collapse petlibro"
                        }
                        title={
                          collapsedWidgets.petlibro ? "Expand petlibro" : "Collapse petlibro"
                        }
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          {collapsedWidgets.petlibro ? (
                            <path d="M6 15l6-6 6 6" />
                          ) : (
                            <path d="M6 9l6 6 6-6" />
                          )}
                        </svg>
                      </button>
                    </div>
                  </div>
                  {collapsedWidgets.petlibro || status === null ? null : !status.petlibroConfigured ? (
                    <div className="mt-3 space-y-3">
                      <p className="text-base text-slate-300 sm:text-lg">
                        Link Petlibro to show today&apos;s food and water for cat diet advice.
                      </p>
                      <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-400 sm:text-base">
                        <li>
                          Use an email + password account created in the Petlibro app (not Google
                          Sign-In, not website-only signup).
                        </li>
                        <li>
                          Prefer a second shared account so the phone app keeps its own session.
                        </li>
                        <li>Link below, then ask the AI tab about diet, portions, or hydration.</li>
                      </ol>
                      <div className="space-y-2">
                        <input
                          type="email"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white outline-none focus:border-sky-500"
                          placeholder="Petlibro email"
                          aria-label="Petlibro email"
                          value={petlibroLinkEmail}
                          onChange={(e) => setPetlibroLinkEmail(e.currentTarget.value)}
                        />
                        <input
                          type="password"
                          className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white outline-none focus:border-sky-500"
                          placeholder="Petlibro password"
                          aria-label="Petlibro password"
                          value={petlibroLinkPassword}
                          onChange={(e) => setPetlibroLinkPassword(e.currentTarget.value)}
                        />
                      </div>
                      <button
                        type="button"
                        disabled={busy === "petlibro-link"}
                        className="inline-flex rounded-md bg-sky-600 px-4 py-2 text-base font-medium text-white hover:bg-sky-500 disabled:opacity-50 sm:text-lg"
                        onClick={() => void linkPetlibro()}
                      >
                        {busy === "petlibro-link" ? "Linking…" : "Link Petlibro"}
                      </button>
                      <p className="text-xs text-slate-500 sm:text-sm">
                        Link with the Petlibro account email and password.
                      </p>
                    </div>
                  ) : petlibro?.error ? (
                    <p className="mt-3 text-base text-rose-300 sm:text-lg">{petlibro.error}</p>
                  ) : petlibro ? (
                    <div className="mt-3 space-y-3">
                      <div className="grid grid-cols-2 gap-2 text-sm sm:text-base">
                        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
                          <p className="text-xs uppercase tracking-wide text-slate-500">Food today</p>
                          <p className="mt-1 font-medium tabular-nums text-slate-100">
                            {petlibroFoodAmount !== null
                              ? `${petlibroFoodAmount} ${petlibroFoodUnit}`
                              : "—"}
                          </p>
                        </div>
                        <div className="rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2">
                          <p className="text-xs uppercase tracking-wide text-slate-500">Water today</p>
                          <p className="mt-1 font-medium tabular-nums text-slate-100">
                            {petlibroWaterMl !== null
                              ? `${Math.round(petlibroWaterMl)} ml${
                                  petlibroWaterTimes !== null ? ` · ${petlibroWaterTimes}×` : ""
                                }`
                              : "—"}
                          </p>
                        </div>
                      </div>
                      {petlibroDevices.length ? (
                        <ul className="space-y-2 text-sm text-slate-300 sm:text-base">
                          {petlibroDevices.map((d) => (
                            <li
                              key={d.deviceSn || d.name}
                              className="rounded-lg border border-slate-800 bg-slate-950/30 px-3 py-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <p className="truncate font-medium text-slate-100">{d.name}</p>
                                <p className="shrink-0 text-xs uppercase tracking-wide text-slate-500">
                                  {d.kind}
                                  {d.online === false ? " · offline" : ""}
                                </p>
                              </div>
                              {d.kind === "feeder" && d.feeder ? (
                                <p className="mt-1 tabular-nums text-slate-400">
                                  {typeof d.feeder.todayFeedingAmount === "number"
                                    ? `${d.feeder.todayFeedingAmount} ${d.feeder.todayFeedingUnit || "cups"}`
                                    : "—"}
                                  {typeof d.feeder.todayFeedingTimes === "number"
                                    ? ` · ${d.feeder.todayFeedingTimes} feeds`
                                    : ""}
                                  {d.feeder.foodLow ? " · food low" : ""}
                                </p>
                              ) : null}
                              {d.kind === "fountain" && d.fountain ? (
                                <p className="mt-1 tabular-nums text-slate-400">
                                  {typeof d.fountain.todayDrinkMl === "number"
                                    ? `${Math.round(d.fountain.todayDrinkMl)} ml`
                                    : "—"}
                                  {typeof d.fountain.todayDrinkTimes === "number"
                                    ? ` · ${d.fountain.todayDrinkTimes}×`
                                    : ""}
                                  {typeof d.fountain.waterLevelPercent === "number"
                                    ? ` · ${Math.round(d.fountain.waterLevelPercent)}% full`
                                    : ""}
                                </p>
                              ) : null}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="text-sm text-slate-400 sm:text-base">
                          No feeders or fountains on this account yet.
                        </p>
                      )}
                    </div>
                  ) : (
                    <p className="mt-3 text-base text-slate-400 sm:text-lg">Loading petlibro…</p>
                  )}
                </section>
              ),
              spotify: (
                <section
                  className={`min-w-0 shrink-0 overflow-hidden rounded-xl border p-3 shadow-lg transition-colors duration-500 sm:rounded-2xl sm:p-4 ${
                    spotifyIsPlaying
                      ? "border-[#1db954]/50 bg-[#1db954]/30 shadow-[#1db954]/20"
                      : "border-slate-800 bg-slate-900/60 shadow-slate-950/40"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {collapsedWidgets.spotify ? (
                        <SpotifyAlbumTitleIcon coverUrl={spotifyCover} />
                      ) : null}
                      <h2 className="truncate text-xl font-medium text-white sm:text-2xl">Spotify</h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => void fetchBoard()}
                        aria-label="Refresh spotify"
                        title="Refresh spotify"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                          <path d="M21 3v6h-6" />
                        </svg>
                      </button>
                      {status?.spotifyConfigured && status.spotifyLinked ? (
                        <button
                          type="button"
                          disabled={busy === "spotify-disconnect"}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-rose-200 disabled:opacity-50"
                          onClick={() => void disconnectSpotify()}
                          aria-label="Log out of Spotify"
                          title="Log out"
                        >
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 24 24"
                            className={`h-5 w-5 ${busy === "spotify-disconnect" ? "animate-pulse" : ""}`}
                            fill="none"
                            stroke="currentColor"
                            strokeWidth="1.8"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          >
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <path d="M16 17l5-5-5-5" />
                            <path d="M21 12H9" />
                          </svg>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => toggleWidgetCollapse("spotify")}
                        aria-label={collapsedWidgets.spotify ? "Expand spotify" : "Collapse spotify"}
                        title={collapsedWidgets.spotify ? "Expand spotify" : "Collapse spotify"}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          {collapsedWidgets.spotify ? (
                            <path d="M6 15l6-6 6 6" />
                          ) : (
                            <path d="M6 9l6 6 6-6" />
                          )}
                        </svg>
                      </button>
                    </div>
                  </div>
                  {collapsedWidgets.spotify || status === null ? null : !status.spotifyConfigured ? (
                    <p className="mt-3 text-base text-slate-400 sm:text-lg">
                      Spotify isn&apos;t set up on this server yet.
                    </p>
                  ) : !status.spotifyLinked ? (
                    <div className="mt-3 space-y-3">
                      <p className="text-base text-slate-300 sm:text-lg">
                        Link Spotify to show now-playing and control playback.
                      </p>
                      <a
                        className="inline-flex rounded-md bg-green-500 px-4 py-2 text-base font-medium text-slate-950 hover:bg-green-400 sm:text-lg"
                        href="/api/auth/spotify"
                      >
                        Link Spotify
                      </a>
                    </div>
                  ) : (
                    <div className="mt-3 min-w-0 space-y-3 overflow-hidden">
                      {spotifyNotice ? (
                        <p className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200 sm:text-base">
                          {spotifyNotice}
                        </p>
                      ) : null}
                      <div className="flex min-w-0 items-start gap-3">
                        <div className="min-w-0 flex-1 space-y-2.5">
                          <div className="min-h-[6.75rem] rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2.5">
                            <div className="flex items-center gap-3">
                              {spotifyCover ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={spotifyCover}
                                  alt=""
                                  width={56}
                                  height={56}
                                  decoding="async"
                                  loading="lazy"
                                  className="h-14 w-14 shrink-0 rounded-md object-cover"
                                />
                              ) : (
                                <div className="h-14 w-14 shrink-0 rounded-md border border-slate-700 bg-slate-900/70" />
                              )}
                              <div className="min-w-0 flex-1">
                                {spotifyTrack ? (
                                  <>
                                    <p className="truncate text-base font-semibold text-white sm:text-lg">
                                      {spotifyTrack.name ?? "Unknown track"}
                                    </p>
                                    <p className="truncate text-sm text-slate-400 sm:text-base">
                                      {spotifyArtist || "Unknown artist"}
                                    </p>
                                    <p className="truncate text-xs uppercase tracking-wide text-slate-500 sm:text-sm">
                                      {spotifyTrack.album?.name ?? "Unknown album"}
                                    </p>
                                  </>
                                ) : (
                                  <>
                                    <p className="truncate text-base font-semibold text-slate-300 sm:text-lg">
                                      Nothing is currently playing
                                    </p>
                                    <p className="truncate text-sm text-slate-500 sm:text-base">
                                      Pick something from Search to start music.
                                    </p>
                                  </>
                                )}
                              </div>
                            </div>
                            {spotifyTrack && spotifyDurationMs > 0 ? (
                              <SpotifyProgressSeek
                                isPlaying={spotifyIsPlaying}
                                progressMs={Number(spotifyPlayback?.progress_ms ?? 0)}
                                durationMs={spotifyDurationMs}
                                trackKey={String(spotifyTrack.id ?? spotifyTrack.name ?? "")}
                                onSeek={async (positionMs) => {
                                  await spotifyControl("seek", { positionMs });
                                }}
                              />
                            ) : (
                              <div className="mt-2 h-[1.125rem]" aria-hidden />
                            )}
                          </div>

                          <div className="flex min-w-0 items-center gap-2">
                            <select
                              className="max-w-full min-w-0 flex-1 truncate rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-2 text-sm text-white outline-none focus:border-sky-500 sm:px-3 sm:text-base"
                              aria-label="Playback device"
                              value={spotifyEffectiveDeviceId}
                              onChange={(e) => {
                                const nextDeviceId = e.target.value;
                                if (
                                  nextDeviceId === spotifySdkDeviceId ||
                                  spotifyLiveDeviceIds.has(nextDeviceId)
                                ) {
                                  setSpotifySelectedDeviceId(nextDeviceId);
                                  void spotifyControl("set_device", { deviceId: nextDeviceId });
                                } else {
                                  setSpotifyNotice(
                                    "Selected device is last seen only. Open Spotify on that device first, then refresh devices.",
                                  );
                                }
                              }}
                            >
                              {spotifySdkDeviceId && !spotifySdkInDeviceList ? (
                                <option value={spotifySdkDeviceId}>
                                  FamilyBoard Web Player{" "}
                                  {spotifyActiveDevice?.id === spotifySdkDeviceId ? "• active" : ""}
                                </option>
                              ) : null}
                              {spotifyDeviceOptions.length === 0 ? (
                                <option value="">No devices found</option>
                              ) : (
                                spotifyDeviceOptions.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.name ?? "Unknown"}{" "}
                                    {d.is_active
                                      ? "• active"
                                      : spotifyDevices.some((live) => live.id === d.id)
                                        ? ""
                                        : "• last seen"}
                                  </option>
                                ))
                              )}
                            </select>
                            <button
                              type="button"
                              disabled={busy === "spotify-refresh-devices"}
                              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md border border-slate-600 text-slate-100 hover:border-slate-400 disabled:opacity-50"
                              onClick={() => void refreshSpotifyDevices()}
                              aria-label="Refresh devices"
                              title="Refresh devices"
                            >
                              <svg
                                aria-hidden="true"
                                viewBox="0 0 24 24"
                                className={`h-4 w-4 ${busy === "spotify-refresh-devices" ? "animate-spin" : ""}`}
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.8"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              >
                                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                                <path d="M21 3v6h-6" />
                              </svg>
                            </button>
                          </div>
                          <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={busy === "spotify-previous"}
                                className="rounded-md border border-slate-600 px-3 py-1.5 text-sm text-slate-100 hover:border-slate-400 disabled:opacity-50 sm:text-base"
                                onClick={() => void spotifyControl("previous")}
                              >
                                Prev
                              </button>
                              {spotifyPlayback?.is_playing ? (
                                <button
                                  type="button"
                                  disabled={busy === "spotify-pause"}
                                  className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50 sm:text-base"
                                  onClick={() => void spotifyControl("pause")}
                                >
                                  Pause
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={busy === "spotify-play"}
                                  className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50 sm:text-base"
                                  onClick={() =>
                                    void spotifyControl("play", {
                                      deviceId: spotifyEffectiveDeviceId || undefined,
                                    })
                                  }
                                >
                                  Play
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy === "spotify-next"}
                                className="rounded-md border border-slate-600 px-3 py-1.5 text-sm text-slate-100 hover:border-slate-400 disabled:opacity-50 sm:text-base"
                                onClick={() => void spotifyControl("next")}
                              >
                                Next
                              </button>
                              <button
                                type="button"
                                className="rounded-md border border-slate-600 p-2 text-slate-100 hover:border-slate-400"
                                onClick={() => setSpotifyPickOpen(true)}
                                aria-label="Search music"
                                title="Search music"
                              >
                                <svg
                                  viewBox="0 0 24 24"
                                  className="h-4 w-4"
                                  fill="none"
                                  stroke="currentColor"
                                  strokeWidth="1.8"
                                  strokeLinecap="round"
                                  strokeLinejoin="round"
                                >
                                  <circle cx="11" cy="11" r="7" />
                                  <path d="M20 20l-3.5-3.5" />
                                </svg>
                              </button>
                          </div>
                        </div>
                        <div
                          className="flex w-[4.75rem] shrink-0 flex-col items-center gap-1.5 self-start rounded-lg border border-slate-800 bg-slate-950/35 px-2 pb-2 pt-2.5"
                          aria-label="Volume"
                        >
                          <button
                            type="button"
                            disabled={
                              !spotifyActiveDevice ||
                              spotifyVolumeBusy ||
                              spotifyVolumeDisplay >= 100
                            }
                            className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-600 text-3xl leading-none text-slate-100 hover:border-sky-500 hover:bg-slate-800/80 disabled:opacity-40 sm:h-14 sm:w-14"
                            aria-label="Volume up"
                            onClick={() => void adjustSpotifyVolume(SPOTIFY_VOLUME_STEP)}
                          >
                            +
                          </button>
                          <span
                            className={`min-h-[2.25rem] tabular-nums text-2xl font-semibold leading-none transition-colors sm:text-3xl ${
                              spotifyVolumeIsPending ? "text-slate-500" : "text-white"
                            }`}
                          >
                            {spotifyVolumeDisplay}
                          </span>
                          <button
                            type="button"
                            disabled={
                              !spotifyActiveDevice ||
                              spotifyVolumeBusy ||
                              spotifyVolumeDisplay <= 0
                            }
                            className="flex h-12 w-12 items-center justify-center rounded-xl border border-slate-600 text-3xl leading-none text-slate-100 hover:border-sky-500 hover:bg-slate-800/80 disabled:opacity-40 sm:h-14 sm:w-14"
                            aria-label="Volume down"
                            onClick={() => void adjustSpotifyVolume(-SPOTIFY_VOLUME_STEP)}
                          >
                            −
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </section>
              ),
              hue: (
                <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 shadow-lg shadow-slate-950/40 sm:rounded-2xl sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {collapsedWidgets.hue ? <HueBulbTitleIcon on={hueAnyOn} /> : null}
                      <h2 className="truncate text-xl font-medium text-white sm:text-2xl">Hue</h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => void fetchBoard()}
                        aria-label="Refresh hue"
                        title="Refresh hue"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                          <path d="M21 3v6h-6" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => toggleWidgetCollapse("hue")}
                        aria-label={collapsedWidgets.hue ? "Expand hue" : "Collapse hue"}
                        title={collapsedWidgets.hue ? "Expand hue" : "Collapse hue"}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          {collapsedWidgets.hue ? (
                            <path d="M6 15l6-6 6 6" />
                          ) : (
                            <path d="M6 9l6 6 6-6" />
                          )}
                        </svg>
                      </button>
                    </div>
                  </div>
                  {collapsedWidgets.hue || status === null ? null : !status.huePaired ? (
                    <div className="mt-3 space-y-3 text-base text-slate-300 sm:text-lg">
                      <p>
                        {status.hueBridgeIp
                          ? `Bridge address on file: ${status.hueBridgeIp}. `
                          : "No bridge address yet — Find bridge looks it up on the home network. "}
                        Press the{" "}
                        <span className="font-medium text-white">link</span> button on
                        the bridge, then pair within about 30 seconds.
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          disabled={busy === "hue-rediscover"}
                          onClick={() => void rediscoverHue()}
                          className="w-full rounded-md border border-slate-600 bg-slate-800 px-4 py-2.5 text-base font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50 sm:text-lg"
                        >
                          {busy === "hue-rediscover" ? "Finding…" : "Find bridge"}
                        </button>
                        <button
                          type="button"
                          disabled={busy === "pair"}
                          onClick={() => void pairHue()}
                          className="w-full rounded-md bg-amber-500 px-4 py-2.5 text-base font-medium text-slate-950 hover:bg-amber-400 disabled:opacity-50 sm:text-lg"
                        >
                          {busy === "pair" ? "Pairing…" : "Pair bridge"}
                        </button>
                      </div>
                    </div>
                  ) : hueError ? (
                    <div className="mt-3 space-y-3 text-base text-slate-300 sm:text-lg">
                      <p className="text-amber-200/90">{hueError}</p>
                      <p>
                        After a blackout the bridge often gets a new IP. Tap{" "}
                        <span className="font-medium text-white">Find bridge</span> to
                        rediscover it
                        {hueNeedsPair
                          ? "; if that still fails, press the link button and Pair again"
                          : " (you usually do not need to press the link button)"}
                        .
                      </p>
                      <div className="flex flex-col gap-2 sm:flex-row">
                        <button
                          type="button"
                          disabled={busy === "hue-rediscover"}
                          onClick={() => void rediscoverHue()}
                          className="w-full rounded-md bg-amber-500 px-4 py-2.5 text-base font-medium text-slate-950 hover:bg-amber-400 disabled:opacity-50 sm:text-lg"
                        >
                          {busy === "hue-rediscover" ? "Finding…" : "Find bridge"}
                        </button>
                        {hueNeedsPair ? (
                          <button
                            type="button"
                            disabled={busy === "pair"}
                            onClick={() => void pairHue()}
                            className="w-full rounded-md border border-amber-500/70 bg-amber-500/15 px-4 py-2.5 text-base font-medium text-amber-100 hover:bg-amber-500/25 disabled:opacity-50 sm:text-lg"
                          >
                            {busy === "pair" ? "Pairing…" : "Pair bridge"}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ) : areas.length === 0 ? (
                    <div className="mt-3 space-y-3 text-base text-slate-400 sm:text-lg">
                      <p>No rooms or zones found.</p>
                      <button
                        type="button"
                        disabled={busy === "hue-rediscover"}
                        onClick={() => void rediscoverHue()}
                        className="w-full rounded-md border border-slate-600 bg-slate-800 px-4 py-2.5 text-base font-medium text-slate-100 hover:bg-slate-700 disabled:opacity-50 sm:text-lg"
                      >
                        {busy === "hue-rediscover" ? "Finding…" : "Find bridge"}
                      </button>
                    </div>
                  ) : (
                    <div className="mt-2.5 space-y-2.5">
                      <ul className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                        {pinnedHueAreas.map((area) => (
                          <li
                            key={area.id}
                            className="rounded-lg border border-slate-800 bg-slate-950/30 px-2.5 py-1.5"
                          >
                            <div className="mb-1 flex items-center justify-between gap-2">
                              <p className="min-w-0 truncate text-xs font-medium text-slate-200 sm:text-sm">
                                {area.name}
                              </p>
                              <span className="shrink-0 text-[10px] uppercase tracking-wide text-slate-500 sm:text-xs">
                                {area.type}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <select
                                className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white outline-none focus:border-sky-500 sm:text-sm"
                                value={hueThemeByArea[area.id] ?? "relax"}
                                onChange={(e) => {
                                  const theme = e.target.value as HueThemeKey;
                                  setHueThemeByArea((prev) => ({
                                    ...prev,
                                    [area.id]: theme,
                                  }));
                                  void applyHueTheme(area.id, theme);
                                }}
                                disabled={busy === `hue-theme-${area.id}`}
                              >
                                {HUE_THEME_OPTIONS.map((opt) => (
                                  <option key={opt.key} value={opt.key}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                              <button
                                type="button"
                                disabled={busy === `hue-${area.id}`}
                                onClick={() => void toggleArea(area.id, !area.on)}
                                className={`rounded-md px-3 py-1.5 text-sm font-medium sm:text-base ${
                                  area.on
                                    ? "border border-amber-500/70 bg-amber-500/20 text-amber-100"
                                    : "border border-slate-700 bg-slate-800 text-slate-200"
                                } disabled:opacity-40`}
                              >
                                {area.on ? "On" : "Off"}
                              </button>
                            </div>
                            <HueBrightnessSlider
                              key={`${area.id}-${area.brightness ?? "x"}-${area.on}`}
                              name={area.name}
                              value={area.on ? (area.brightness ?? 100) : 0}
                              disabled={busy === `hue-bri-${area.id}`}
                              onCommit={(pct) => void applyHueBrightness(area.id, pct)}
                            />
                          </li>
                        ))}
                      </ul>
                      {otherHueAreas.length > 0 ? (
                        <div className="rounded-lg border border-slate-800 bg-slate-950/20">
                          <button
                            type="button"
                            className="flex w-full items-center justify-between px-3 py-2 text-left text-sm font-medium text-slate-300 hover:text-white sm:text-base"
                            onClick={() => setShowOtherHueAreas((v) => !v)}
                          >
                            <span>Other rooms and zones ({otherHueAreas.length})</span>
                            <span className="text-xs text-slate-500">
                              {showOtherHueAreas ? "Hide" : "Show"}
                            </span>
                          </button>
                          {showOtherHueAreas ? (
                            <ul className="grid grid-cols-1 gap-1.5 border-t border-slate-800 p-2 sm:grid-cols-2">
                              {otherHueAreas.map((area) => (
                                <li
                                  key={area.id}
                                  className="rounded-lg border border-slate-800 bg-slate-950/30 px-2.5 py-1.5"
                                >
                                  <div className="mb-1 flex items-center justify-between gap-2">
                                    <p className="min-w-0 truncate text-xs font-medium text-slate-200 sm:text-sm">
                                      {area.name}
                                    </p>
                                    <span className="shrink-0 text-[10px] uppercase tracking-wide text-slate-500 sm:text-xs">
                                      {area.type}
                                    </span>
                                  </div>
                                  <div className="flex items-center gap-2">
                                    <select
                                      className="min-w-0 flex-1 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-xs text-white outline-none focus:border-sky-500 sm:text-sm"
                                      value={hueThemeByArea[area.id] ?? "relax"}
                                      onChange={(e) => {
                                        const theme = e.target.value as HueThemeKey;
                                        setHueThemeByArea((prev) => ({
                                          ...prev,
                                          [area.id]: theme,
                                        }));
                                        void applyHueTheme(area.id, theme);
                                      }}
                                      disabled={busy === `hue-theme-${area.id}`}
                                    >
                                      {HUE_THEME_OPTIONS.map((opt) => (
                                        <option key={opt.key} value={opt.key}>
                                          {opt.label}
                                        </option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={busy === `hue-${area.id}`}
                                      onClick={() => void toggleArea(area.id, !area.on)}
                                      className={`rounded-md px-3 py-1.5 text-sm font-medium sm:text-base ${
                                        area.on
                                          ? "border border-amber-500/70 bg-amber-500/20 text-amber-100"
                                          : "bg-slate-800 text-slate-200"
                                      } disabled:opacity-40`}
                                    >
                                      {area.on ? "On" : "Off"}
                                    </button>
                                  </div>
                                  <HueBrightnessSlider
                                    key={`${area.id}-${area.brightness ?? "x"}-${area.on}`}
                                    name={area.name}
                                    value={area.on ? (area.brightness ?? 100) : 0}
                                    disabled={busy === `hue-bri-${area.id}`}
                                    onCommit={(pct) => void applyHueBrightness(area.id, pct)}
                                  />
                                </li>
                              ))}
                            </ul>
                          ) : null}
                        </div>
                      ) : null}
                      {pinnedHueAreas.length === 0 ? (
                        <p className="text-xs text-slate-500 sm:text-sm">
                          Pinned rooms (TV, Living Room, Caro, Office) are not available on this bridge.
                        </p>
                      ) : null}
                    </div>
                  )}
                </section>
              ),
              nest: (
                <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 shadow-lg shadow-slate-950/40 sm:rounded-2xl sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {collapsedWidgets.nest ? (
                        <IndoorTempTitleIcon tempF={indoorTitleTempF} />
                      ) : null}
                      <h2 className="truncate text-xl font-medium text-white sm:text-2xl">Indoor</h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => void fetchBoard()}
                        aria-label="Refresh indoor climate"
                        title="Refresh indoor climate"
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                          <path d="M21 3v6h-6" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => toggleWidgetCollapse("nest")}
                        aria-label={collapsedWidgets.nest ? "Expand indoor" : "Collapse indoor"}
                        title={collapsedWidgets.nest ? "Expand indoor" : "Collapse indoor"}
                      >
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          {collapsedWidgets.nest ? (
                            <path d="M6 15l6-6 6 6" />
                          ) : (
                            <path d="M6 9l6 6 6-6" />
                          )}
                        </svg>
                      </button>
                    </div>
                  </div>
                  {collapsedWidgets.nest || status === null ? null : !status.googleConfigured ? (
                    <p className="mt-3 text-base text-slate-400 sm:text-lg">
                      Google isn&apos;t connected on this server yet.
                    </p>
                  ) : !status.googleLinked ? (
                    <div className="mt-3 space-y-3">
                      <p className="text-base text-slate-300 sm:text-lg">
                        Link Google to read Nest indoor climate.
                      </p>
                      <a
                        className="inline-flex rounded-md bg-white px-4 py-2 text-base font-medium text-slate-900 hover:bg-slate-100 sm:text-lg"
                        href="/api/auth/google"
                      >
                        Link Google
                      </a>
                    </div>
                  ) : !status.nestConfigured ? (
                    <p className="mt-3 text-base text-slate-400 sm:text-lg">
                      Nest indoor readings aren&apos;t set up on this server yet.
                    </p>
                  ) : indoorClimate?.hasData ? (
                    <div className="mt-3 space-y-3">
                      <NestPresenceHeatStatus onClipToChat={onClipToChat} />
                      <NestThermostatControls
                        thermostats={indoorClimate.thermostats ?? []}
                        onUpdate={(t) =>
                          setIndoorClimate((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  thermostats: (prev.thermostats ?? []).map((x) =>
                                    x.id === t.id ? t : x,
                                  ),
                                }
                              : prev,
                          )
                        }
                      />
                      <IndoorClimateCharts history={indoorClimate.history ?? []} />
                    </div>
                  ) : indoorClimate?.error ? (
                    <div className="mt-3 space-y-2">
                      <p className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200 sm:text-base">
                        {indoorClimate.error}
                      </p>
                      <a
                        className="inline-flex rounded-md bg-sky-600 px-4 py-2 text-sm font-medium text-white hover:bg-sky-500 sm:text-base"
                        href="/api/auth/nest/pcm"
                      >
                        Authorize Nest devices
                      </a>
                      {indoorClimate.history && indoorClimate.history.length > 0 ? (
                        <IndoorClimateCharts history={indoorClimate.history} />
                      ) : null}
                    </div>
                  ) : (
                    <p className="mt-3 text-base text-slate-400 sm:text-lg">Loading indoor climate…</p>
                  )}
                </section>
              ),
              presence: (
                <section className="rounded-xl border border-slate-800 bg-slate-900/60 p-3 shadow-lg shadow-slate-950/40 sm:rounded-2xl sm:p-4">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      {collapsedWidgets.presence ? (
                        <span
                          className={`${WIDGET_TITLE_ICON} flex items-center justify-center rounded-lg border border-slate-700 bg-slate-950/70 text-sm font-semibold tabular-nums text-emerald-300`}
                          aria-hidden
                        >
                          {presence?.homeCount ?? "·"}
                        </span>
                      ) : null}
                      <h2 className="truncate text-xl font-medium text-white sm:text-2xl">
                        Who&apos;s home
                      </h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => void fetchBoard()}
                        aria-label="Refresh who's home"
                        title="Refresh"
                      >
                        <svg
                          aria-hidden
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <path d="M21 12a9 9 0 1 1-2.1-5.7" />
                          <path d="M21 3v6h-6" />
                        </svg>
                      </button>
                      <button
                        type="button"
                        className="rounded-md p-1.5 text-slate-400 hover:bg-slate-800/70 hover:text-white"
                        onClick={() => toggleWidgetCollapse("presence")}
                        aria-label={
                          collapsedWidgets.presence
                            ? "Expand who's home"
                            : "Collapse who's home"
                        }
                        title={
                          collapsedWidgets.presence ? "Expand" : "Collapse"
                        }
                      >
                        <svg
                          aria-hidden
                          viewBox="0 0 24 24"
                          className="h-5 w-5"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          {collapsedWidgets.presence ? (
                            <path d="M6 15l6-6 6 6" />
                          ) : (
                            <path d="M6 9l6 6 6-6" />
                          )}
                        </svg>
                      </button>
                    </div>
                  </div>
                  {collapsedWidgets.presence ? null : !presence?.configured ? (
                    <p className="mt-3 text-base text-slate-400 sm:text-lg">
                      Map phones in Settings → Who&apos;s home (DHCP reservation
                      + Private Wi‑Fi Address off on the home SSID).
                    </p>
                  ) : !(presence.people && presence.people.length) ? (
                    <p className="mt-3 text-base text-slate-400 sm:text-lg">
                      Waiting for the first LAN probe…
                    </p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {presence.people.map((p) => (
                        <li
                          key={p.personPath}
                          className="flex items-center justify-between gap-2 text-base sm:text-lg"
                        >
                          <span className="truncate text-slate-100">{p.name}</span>
                          <span
                            className={`shrink-0 tabular-nums ${
                              p.home ? "text-emerald-300" : "text-slate-500"
                            }`}
                          >
                            {p.home ? "Home" : "Away"}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ),
              };

              const arrangeChrome = (key: BoardWidgetKey) => {
                if (!widgetArrangeMode) return null;
                const idx = widgetLayout.order.indexOf(key);
                return (
                  <div className="mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-slate-700 bg-slate-950/70 px-2 py-1.5">
                    <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-slate-200 sm:text-base">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-sky-500"
                        checked={widgetLayout.enabled[key]}
                        onChange={() => toggleWidgetEnabled(key)}
                      />
                      <span className="truncate font-medium">
                        {BOARD_WIDGET_META[key].title}
                        {!widgetLayout.enabled[key] ? " (hidden on Board)" : ""}
                      </span>
                    </label>
                    <button
                      type="button"
                      className="rounded-md border border-slate-700 px-2 py-1 text-sm text-slate-200 disabled:opacity-40"
                      disabled={idx <= 0}
                      onClick={() => moveWidget(key, "up")}
                      aria-label={`Move ${BOARD_WIDGET_META[key].title} up`}
                    >
                      ↑
                    </button>
                    <button
                      type="button"
                      className="rounded-md border border-slate-700 px-2 py-1 text-sm text-slate-200 disabled:opacity-40"
                      disabled={idx < 0 || idx >= widgetLayout.order.length - 1}
                      onClick={() => moveWidget(key, "down")}
                      aria-label={`Move ${BOARD_WIDGET_META[key].title} down`}
                    >
                      ↓
                    </button>
                  </div>
                );
              };

              if (widgetsExpanded) {
                // Dedicated Widgets page: full catalog (ignore Board-column
                // enabled flags). fetchBoard polls disabled widgets while
                // expanded so none stick on "Loading…".
                const keys = widgetLayout.order;
                return (
                  <div className="columns-1 gap-x-3 sm:columns-2 lg:columns-3 2xl:columns-4">
                    {keys.map((key) => (
                      <div key={key} className="mb-3 min-w-0 break-inside-avoid">
                        {arrangeChrome(key)}
                        {widgetNodes[key]}
                      </div>
                    ))}
                  </div>
                );
              }

              const keys = widgetArrangeMode
                ? widgetLayout.order
                : boardColumnKeys(widgetLayout);
              return keys.map((key) => (
                <div key={key} className="min-w-0 shrink-0">
                  {arrangeChrome(key)}
                  {widgetLayout.enabled[key] || widgetArrangeMode
                    ? widgetNodes[key]
                    : null}
                </div>
              ));
            })()}
          </div>
        </div>
      </div>

      {newEventOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          onClick={() => setNewEventOpen(false)}
          role="presentation"
        >
          <div
            className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-700 bg-slate-900 shadow-2xl sm:max-h-[90dvh] sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-event-modal-title"
          >
            <div className="shrink-0 border-b border-slate-800 px-5 py-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3
                    id="new-event-modal-title"
                    className="text-xl font-semibold tracking-tight text-white sm:text-2xl"
                  >
                    New event
                  </h3>
                  <p className="mt-1 truncate text-sm text-slate-500">
                    {calendars.find((c) => c.id === selectedCalendarId)?.summary ??
                      selectedCalendarId}
                  </p>
                </div>
                <button
                  type="button"
                  className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
                  aria-label="Close"
                  onClick={() => setNewEventOpen(false)}
                >
                  <span className="block text-xl leading-none" aria-hidden>
                    ×
                  </span>
                </button>
              </div>
            </div>
            <div className="board-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
              <EventFormTimeZoneBar displayTz={displayTz} />
              <label className="block text-xs font-medium uppercase tracking-wide text-slate-500">
                Title
                <IsolatedDefaultTextInput
                  resetKey={newSummaryKey}
                  initialValue=""
                  inputRef={newSummaryRef}
                  className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white outline-none focus:border-sky-500 sm:text-lg"
                  placeholder="Event title"
                  autoFocus
                />
              </label>
              <label className="flex cursor-pointer items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-950/40 px-3 py-2.5 text-base text-slate-200 sm:text-lg">
                <input
                  type="checkbox"
                  className="h-5 w-5 shrink-0 rounded border-slate-600 bg-slate-900 accent-sky-500"
                  checked={newAllDay}
                  onChange={(e) => onNewAllDayChange(e.target.checked)}
                />
                <span>All-day event</span>
              </label>
              <EventDateTimePicker
                label={newAllDay ? "Start date" : "Start"}
                value={newTimes.start}
                allDay={newAllDay}
                onChange={(start) => {
                  setNewTimes((t) => ({ ...t, start }));
                  if (newRepeat === "weekly" && newByDay.length === 1) {
                    const prev = weekdayCodeFromDateKey(newTimes.start.slice(0, 10));
                    const next = weekdayCodeFromDateKey(start.slice(0, 10));
                    if (prev && next && newByDay[0] === prev) setNewByDay([next]);
                  }
                }}
              />
              <EventDateTimePicker
                label={newAllDay ? "End date (inclusive)" : "End"}
                value={newTimes.end}
                allDay={newAllDay}
                min={newTimes.start}
                onChange={(end) => setNewTimes((t) => ({ ...t, end }))}
              />
              <EventRepeatFields
                startValue={newTimes.start}
                repeat={newRepeat}
                interval={newInterval}
                byDay={newByDay}
                until={newUntil}
                onRepeat={setNewRepeat}
                onInterval={setNewInterval}
                onByDay={setNewByDay}
                onUntil={setNewUntil}
              />
            </div>
            <div className="pb-safe flex shrink-0 flex-wrap gap-2 border-t border-slate-800 px-5 py-4">
              <button
                type="button"
                className="rounded-md bg-slate-800 px-4 py-2.5 text-base text-white hover:bg-slate-700 sm:text-lg"
                onClick={() => setNewEventOpen(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={busy === "add"}
                className="rounded-md bg-sky-600 px-4 py-2.5 text-base font-medium text-white hover:bg-sky-500 disabled:opacity-50 sm:text-lg"
                onClick={() => void addEvent()}
              >
                {busy === "add" ? "Saving…" : "Create event"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {editOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          onClick={closeEventModal}
          role="presentation"
        >
          <div
            className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-2xl border border-slate-700 bg-slate-900 shadow-2xl sm:max-h-[90dvh] sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="event-modal-title"
          >
            {eventModalMode === "view" ? (
              <>
                <div className="shrink-0 border-b border-slate-800 px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3
                        id="event-modal-title"
                        className="text-xl font-semibold tracking-tight text-white sm:text-2xl"
                      >
                        {editOpen.summary?.trim() || "(no title)"}
                      </h3>
                    </div>
                    <button
                      type="button"
                      className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
                      aria-label="Close"
                      onClick={closeEventModal}
                    >
                      <span className="block text-xl leading-none" aria-hidden>
                        ×
                      </span>
                    </button>
                  </div>
                </div>
                <div className="board-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
                  {(() => {
                    const when = eventWhenLabel(
                      editOpen,
                      displayTz.displayTimeZone,
                    );
                    const meet = eventMeetUrl(editOpen);
                    const attendees = (editOpen.attendees ?? []).filter(
                      (a) => a.email || a.displayName,
                    );
                    return (
                      <>
                        <div>
                          <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                            When
                          </p>
                          <p className="mt-1 text-base text-slate-100 sm:text-lg">
                            {when.allDay ? (
                              <>
                                <span className="mr-2 rounded-md border border-slate-600 bg-slate-800 px-1.5 py-0.5 text-sm font-medium text-slate-200">
                                  All day
                                </span>
                                {when.text}
                              </>
                            ) : (
                              when.text
                            )}
                          </p>
                        </div>
                        {editOpen.location?.trim() ? (
                          <div>
                            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                              Location
                            </p>
                            <p className="mt-1 whitespace-pre-wrap text-base text-slate-100 sm:text-lg">
                              {editOpen.location.trim()}
                            </p>
                            {eventPlaceWeatherBusy ? (
                              <p className="mt-2 text-sm text-slate-500">
                                Looking up weather…
                              </p>
                            ) : eventPlaceWeatherData?.days.length ? (
                              <div className="mt-2.5 space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/50 px-3 py-2.5">
                                <p className="truncate text-sm text-slate-500">
                                  Weather · {eventPlaceWeatherData.place}
                                </p>
                                <ul className="space-y-1.5">
                                  {eventPlaceWeatherData.days.map((day) => (
                                    <li
                                      key={day.date}
                                      className="flex items-center gap-2.5"
                                    >
                                      <WeatherIcon
                                        code={day.code}
                                        className="h-8 w-8 shrink-0"
                                      />
                                      <div className="min-w-0 flex-1">
                                        <p className="text-base font-medium text-slate-100 sm:text-lg">
                                          {day.label}
                                          <span className="font-normal text-slate-400">
                                            {" "}
                                            · High {Math.round(day.maxF)}° · Low{" "}
                                            {Math.round(day.minF)}°
                                          </span>
                                        </p>
                                        <p className="text-sm text-slate-500">
                                          {formatDateKeyLong(day.date)}
                                        </p>
                                      </div>
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            ) : null}
                          </div>
                        ) : null}
                        {editOpen.description?.trim() ? (
                          <div>
                            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                              Description
                            </p>
                            <p className="mt-1 whitespace-pre-wrap text-base leading-relaxed text-slate-200 sm:text-lg">
                              {editOpen.description.trim()}
                            </p>
                          </div>
                        ) : null}
                        {attendees.length ? (
                          <div>
                            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                              Guests
                            </p>
                            <ul className="mt-1.5 space-y-1">
                              {attendees.map((a) => {
                                const label =
                                  a.displayName?.trim() || a.email || "Guest";
                                const status = a.responseStatus
                                  ? a.responseStatus.replace(/_/g, " ")
                                  : null;
                                return (
                                  <li
                                    key={a.email || label}
                                    className="flex flex-wrap items-baseline gap-x-2 text-base text-slate-100"
                                  >
                                    <span>{label}</span>
                                    {a.email && a.displayName ? (
                                      <span className="text-sm text-slate-500">
                                        {a.email}
                                      </span>
                                    ) : null}
                                    {status ? (
                                      <span className="text-sm capitalize text-slate-500">
                                        · {status}
                                      </span>
                                    ) : null}
                                  </li>
                                );
                              })}
                            </ul>
                          </div>
                        ) : null}
                        {editOpen.organizer &&
                        (editOpen.organizer.displayName || editOpen.organizer.email) &&
                        !editOpen.organizer.self ? (
                          <div>
                            <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                              Organizer
                            </p>
                            <p className="mt-1 text-base text-slate-100">
                              {editOpen.organizer.displayName?.trim() ||
                                editOpen.organizer.email}
                              {editOpen.organizer.displayName && editOpen.organizer.email ? (
                                <span className="ml-2 text-sm text-slate-500">
                                  {editOpen.organizer.email}
                                </span>
                              ) : null}
                            </p>
                          </div>
                        ) : null}
                        {meet ? (
                          <div className="flex flex-wrap gap-2 pt-1">
                            <a
                              href={meet}
                              target="_blank"
                              rel="noreferrer"
                              className="rounded-md border border-emerald-700/60 bg-emerald-950/40 px-3.5 py-2 text-sm font-medium text-emerald-100 hover:border-emerald-500 hover:bg-emerald-900/50"
                            >
                              Join meeting
                            </a>
                          </div>
                        ) : null}
                        {!editOpen.location?.trim() &&
                        !editOpen.description?.trim() &&
                        !attendees.length &&
                        !meet ? (
                          <p className="text-sm text-slate-500">
                            No extra details on this event.
                          </p>
                        ) : null}
                      </>
                    );
                  })()}
                </div>
                <div className="pb-safe flex shrink-0 flex-wrap gap-2 border-t border-slate-800 px-5 py-4">
                  <button
                    type="button"
                    className="rounded-md bg-slate-800 px-4 py-2.5 text-base text-white hover:bg-slate-700 sm:text-lg"
                    onClick={closeEventModal}
                  >
                    Close
                  </button>
                  {onClipToChat ? (
                    <button
                      type="button"
                      className="rounded-md border border-emerald-700/60 bg-emerald-950/40 px-4 py-2.5 text-base font-medium text-emerald-100 hover:border-emerald-500 hover:bg-emerald-900/50 sm:text-lg"
                      onClick={addOpenEventToChat}
                    >
                      Add to chat
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="rounded-md bg-sky-600 px-4 py-2.5 text-base font-medium text-white hover:bg-sky-500 sm:text-lg"
                    onClick={beginEditEvent}
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={busy === "delete"}
                    className="ml-auto rounded-md border border-rose-800/70 px-4 py-2.5 text-base font-medium text-rose-200 hover:border-rose-600 hover:bg-rose-950/40 disabled:opacity-50 sm:text-lg"
                    onClick={() => void deleteEdit()}
                  >
                    {busy === "delete" ? "Deleting…" : "Delete"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className="shrink-0 border-b border-slate-800 px-5 py-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3
                        id="event-modal-title"
                        className="text-xl font-semibold tracking-tight text-white sm:text-2xl"
                      >
                        Edit event
                      </h3>
                      {editAllDay ? (
                        <p className="mt-1 text-sm text-slate-500">All-day</p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
                      aria-label="Close"
                      onClick={closeEventModal}
                    >
                      <span className="block text-xl leading-none" aria-hidden>
                        ×
                      </span>
                    </button>
                  </div>
                </div>
                <div className="board-scrollbar min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4">
                  <EventFormTimeZoneBar displayTz={displayTz} />
                  <label className="block text-xs font-medium uppercase tracking-wide text-slate-500">
                    Title
                    <IsolatedDefaultTextInput
                      resetKey={editSummaryKey}
                      initialValue={editSummaryInitial}
                      inputRef={editSummaryRef}
                      className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2.5 text-base text-white outline-none focus:border-sky-500 sm:text-lg"
                    />
                  </label>
                  <EventDateTimePicker
                    label={editAllDay ? "Start date" : "Start"}
                    value={editStart}
                    allDay={editAllDay}
                    onChange={setEditStart}
                  />
                  <EventDateTimePicker
                    label={editAllDay ? "End date (inclusive)" : "End"}
                    value={editEnd}
                    allDay={editAllDay}
                    min={editStart}
                    onChange={setEditEnd}
                  />
                </div>
                <div className="pb-safe flex shrink-0 flex-wrap gap-2 border-t border-slate-800 px-5 py-4">
                  <button
                    type="button"
                    className="rounded-md bg-slate-800 px-4 py-2.5 text-base text-white hover:bg-slate-700 sm:text-lg"
                    onClick={() => setEventModalMode("view")}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    disabled={busy === "save"}
                    className="rounded-md bg-sky-600 px-4 py-2.5 text-base font-medium text-white hover:bg-sky-500 disabled:opacity-50 sm:text-lg"
                    onClick={() => void saveEdit()}
                  >
                    {busy === "save" ? "Saving…" : "Save"}
                  </button>
                  <button
                    type="button"
                    disabled={busy === "delete"}
                    className="ml-auto rounded-md border border-rose-800/70 px-4 py-2.5 text-base font-medium text-rose-200 hover:border-rose-600 hover:bg-rose-950/40 disabled:opacity-50 sm:text-lg"
                    onClick={() => void deleteEdit()}
                  >
                    {busy === "delete" ? "Deleting…" : "Delete"}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {spotifyPickOpen ? (
        <div
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          onClick={() => setSpotifyPickOpen(false)}
          role="presentation"
        >
          <div
            className="flex h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-slate-700 bg-slate-900 shadow-2xl sm:h-auto sm:max-h-[85dvh] sm:max-w-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="spotify-picker-title"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
              <h3
                id="spotify-picker-title"
                className="text-lg font-semibold tracking-tight text-white sm:text-xl"
              >
                Search music
              </h3>
              <button
                type="button"
                className="rounded-md p-2 text-slate-400 hover:bg-slate-800 hover:text-white"
                aria-label="Close search"
                onClick={() => setSpotifyPickOpen(false)}
              >
                <span className="block text-xl leading-none" aria-hidden>
                  ×
                </span>
              </button>
            </div>

            <div className="shrink-0 px-4 pb-2 pt-3">
              <div className="flex items-center gap-2 rounded-md border border-slate-700 bg-slate-900/90 px-4 py-2.5 shadow-inner shadow-black/20">
                <svg
                  aria-hidden
                  viewBox="0 0 24 24"
                  className="h-5 w-5 shrink-0 text-slate-500"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="11" cy="11" r="7" />
                  <path d="M21 21l-4.3-4.3" />
                </svg>
                <DebouncedTextInput
                  ref={spotifyPickInputRef}
                  className="min-w-0 flex-1 bg-transparent text-base text-white outline-none placeholder:text-slate-500 sm:text-lg"
                  placeholder="What do you want to play?"
                  value={spotifyQuery}
                  onDebouncedChange={setSpotifyQuery}
                  debounceMs={200}
                  onEnter={(q) => {
                    setSpotifyQuery(q);
                    void searchSpotify(q);
                  }}
                />
                <button
                  type="button"
                  className="shrink-0 rounded-md bg-sky-600 px-3 py-1 text-xs font-semibold text-white hover:bg-sky-500 sm:text-sm"
                  onClick={() => {
                    const q = spotifyPickInputRef.current?.value ?? spotifyQuery;
                    setSpotifyQuery(q);
                    void searchSpotify(q);
                  }}
                >
                  Search
                </button>
                {spotifySearching ? (
                  <span className="shrink-0 text-xs font-medium text-sky-400 sm:text-sm">
                    Searching…
                  </span>
                ) : null}
              </div>
              <p className="mt-2 text-xs text-slate-500 sm:text-sm">
                Search playlists, albums, and songs. Results update as you type.
              </p>
            </div>

            <div className="shrink-0 border-b border-slate-800 px-3 pb-2">
              <div className="flex gap-1 overflow-x-auto pb-1">
                {(["recent", "featured", "results"] as const).map((tab) => {
                  const count =
                    tab === "recent"
                      ? spotifyRecentItems.length
                      : tab === "featured"
                        ? spotifyFeaturedPlaylists.length
                        : spotifySearchResults.tracks.length +
                          spotifySearchResults.albums.length +
                          spotifySearchResults.playlists.length;
                  const label =
                    tab === "recent"
                      ? "Recent"
                      : tab === "featured"
                        ? "Featured"
                        : "Results";
                  return (
                    <button
                      key={tab}
                      type="button"
                      className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-semibold sm:text-sm ${
                        spotifyResultTab === tab
                          ? "bg-white text-slate-950"
                          : "border border-slate-700 text-slate-300 hover:border-slate-500"
                      }`}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSpotifyResultTab(tab);
                      }}
                    >
                      {label}
                      {tab === "results" && spotifyQuery.trim().length > 0 ? (
                        <span className="ml-1 tabular-nums opacity-70">{count}</span>
                      ) : tab !== "results" ? (
                        <span className="ml-1 tabular-nums opacity-70">{count}</span>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="board-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2">
              {spotifyResultTab === "results" && spotifyQuery.trim().length < 1 ? (
                <p className="px-1 py-8 text-center text-sm text-slate-500 sm:text-base">
                  Start typing to search playlists, albums, and songs.
                </p>
              ) : spotifyResultTab === "recent" ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <p className="text-xs text-slate-500 sm:text-sm">
                      Source:{" "}
                      <span className="font-medium text-slate-300">
                        {spotifyRecentSource === "account" ? "Spotify account" : "FamilyBoard local"}
                      </span>
                    </p>
                    <button
                      type="button"
                      className="rounded-md border border-slate-700 px-2 py-0.5 text-xs text-slate-300 hover:border-slate-500"
                      onClick={() => void refreshSpotifyAccountRecent()}
                    >
                      Refresh recent
                    </button>
                  </div>
                  {spotifyRecentError ? (
                    <p className="rounded-md border border-amber-700/60 bg-amber-950/30 px-2 py-1 text-xs text-amber-200">
                      {spotifyRecentError}
                    </p>
                  ) : null}
                  {spotifyRecentItems.length === 0 ? (
                    <p className="px-1 py-8 text-center text-sm text-slate-500 sm:text-base">
                      Nothing recent yet.
                    </p>
                  ) : (
                    <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      {spotifyRecentItems.map((item) => (
                        <li
                          key={`rp-${item.kind}-${item.id}`}
                          className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5"
                        >
                          {item.imageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={item.imageUrl}
                              alt=""
                              className="h-14 w-14 shrink-0 rounded-md object-cover shadow-md"
                            />
                          ) : (
                            <div className="h-14 w-14 shrink-0 rounded-md border border-slate-800 bg-slate-900" />
                          )}
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-base font-medium text-white sm:text-lg">
                              {item.name}
                            </p>
                            <p className="truncate text-sm text-slate-400">{item.subtitle}</p>
                          </div>
                          <button
                            type="button"
                            className="shrink-0 rounded-md bg-white/10 px-3 py-1 text-xs font-semibold text-white hover:bg-white/20"
                            onClick={() => {
                              if (item.kind === "track") {
                                void spotifyControl("play_track", {
                                  uri: item.uri,
                                  deviceId: spotifyEffectiveDeviceId || undefined,
                                });
                                return;
                              }
                              void spotifyControl("play_context", {
                                uri: item.uri,
                                deviceId: spotifyEffectiveDeviceId || undefined,
                              });
                            }}
                          >
                            Play
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ) : spotifyResultTab === "featured" ? (
                spotifyFeaturedLoading ? (
                  <p className="px-1 py-8 text-center text-sm text-slate-500 sm:text-base">
                    Loading featured playlists…
                  </p>
                ) : spotifyFeaturedError ? (
                  <div className="space-y-3">
                    <p className="rounded-md border border-amber-700/60 bg-amber-950/30 px-2 py-1 text-xs text-amber-200">
                      {spotifyFeaturedError}
                    </p>
                    <button
                      type="button"
                      className="rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:border-slate-500"
                      onClick={() => void refreshSpotifyFeatured()}
                    >
                      Retry
                    </button>
                  </div>
                ) : spotifyFeaturedPlaylists.length === 0 ? (
                  <p className="px-1 py-8 text-center text-sm text-slate-500 sm:text-base">
                    No featured playlists right now.
                  </p>
                ) : (
                  <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {spotifyFeaturedPlaylists.slice(0, 20).map((p) => (
                      <li
                        key={`fp-${p.id ?? p.uri ?? p.name}`}
                        className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 hover:bg-slate-900/80"
                      >
                        {p.images?.[0]?.url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={p.images[0].url}
                            alt=""
                            className="h-14 w-14 shrink-0 rounded-md object-cover shadow-md"
                          />
                        ) : (
                          <div className="h-14 w-14 shrink-0 rounded-md border border-slate-800 bg-slate-900" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-medium text-white sm:text-lg">
                            {p.name ?? "Unknown playlist"}
                          </p>
                          <p className="truncate text-sm text-slate-400">
                            Featured playlist
                            {p.owner?.display_name ? ` · by ${p.owner.display_name}` : ""}
                          </p>
                        </div>
                        <button
                          type="button"
                          className="shrink-0 rounded-md bg-white/10 px-3 py-1 text-xs font-semibold text-white hover:bg-white/20"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            void spotifyControl("play_context", {
                              uri: spotifyContextUri("playlist", p.id, p.uri),
                              deviceId: spotifyEffectiveDeviceId || undefined,
                            });
                            addSpotifyRecentItem({
                              kind: "playlist",
                              id: p.id ?? p.uri ?? p.name ?? String(Date.now()),
                              name: p.name ?? "Unknown playlist",
                              subtitle: `Featured playlist${p.owner?.display_name ? ` · by ${p.owner.display_name}` : ""}`,
                              imageUrl: p.images?.[0]?.url,
                              uri: spotifyContextUri("playlist", p.id, p.uri),
                            });
                          }}
                        >
                          Play
                        </button>
                      </li>
                    ))}
                  </ul>
                )
              ) : spotifyResultTab === "results" ? (
                spotifySearching ? (
                  <p className="px-1 py-8 text-center text-sm text-slate-500 sm:text-base">
                    Searching…
                  </p>
                ) : spotifySearchResults.tracks.length === 0 &&
                  spotifySearchResults.albums.length === 0 &&
                  spotifySearchResults.playlists.length === 0 ? (
                  <p className="px-1 py-8 text-center text-sm text-slate-500 sm:text-base">
                    No playlists, albums, or songs found.
                  </p>
                ) : (
                  <div className="space-y-5">
                    {spotifySearchResults.playlists.length > 0 ? (
                      <section>
                        <h4 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-400 sm:text-sm">
                          Playlists
                        </h4>
                        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {spotifySearchResults.playlists.map((p) => (
                            <li
                              key={`pp-${p.id}`}
                              className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 hover:bg-slate-900/80"
                            >
                              {p.images?.[0]?.url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={p.images[0].url}
                                  alt=""
                                  className="h-14 w-14 shrink-0 rounded-md object-cover shadow-md"
                                />
                              ) : (
                                <div className="h-14 w-14 shrink-0 rounded-md border border-slate-800 bg-slate-900" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-base font-medium text-white sm:text-lg">
                                  {p.name ?? "Unknown playlist"}
                                </p>
                                <p className="truncate text-sm text-slate-400">
                                  by {p.owner?.display_name ?? "Unknown"}
                                </p>
                              </div>
                              <button
                                type="button"
                                className="shrink-0 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400 sm:text-sm"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  void (async () => {
                                    const ok = await spotifyControl("play_context", {
                                      uri: spotifyContextUri("playlist", p.id, p.uri),
                                      deviceId: spotifyEffectiveDeviceId || undefined,
                                    });
                                    if (ok) {
                                      addSpotifyRecentItem({
                                        kind: "playlist",
                                        id: p.id ?? p.uri ?? p.name ?? String(Date.now()),
                                        name: p.name ?? "Unknown playlist",
                                        subtitle: `Playlist · by ${p.owner?.display_name ?? "Unknown"}`,
                                        imageUrl: p.images?.[0]?.url,
                                        uri: spotifyContextUri("playlist", p.id, p.uri),
                                      });
                                      setSpotifyPickOpen(false);
                                    }
                                  })();
                                }}
                              >
                                Play
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null}
                    {spotifySearchResults.albums.length > 0 ? (
                      <section>
                        <h4 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-400 sm:text-sm">
                          Albums
                        </h4>
                        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {spotifySearchResults.albums.map((a) => (
                            <li
                              key={`ap-${a.id}`}
                              className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5 hover:bg-slate-900/80"
                            >
                              {a.images?.[0]?.url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={a.images[0].url}
                                  alt=""
                                  className="h-14 w-14 shrink-0 rounded-md object-cover shadow-md"
                                />
                              ) : (
                                <div className="h-14 w-14 shrink-0 rounded-md border border-slate-800 bg-slate-900" />
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-base font-medium text-white sm:text-lg">
                                  {a.name ?? "Unknown album"}
                                </p>
                                <p className="truncate text-sm text-slate-400">
                                  {a.artists
                                    ?.map((x) => x.name)
                                    .filter(Boolean)
                                    .join(", ") ?? "Unknown artist"}
                                </p>
                              </div>
                              <button
                                type="button"
                                className="shrink-0 rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-400 sm:text-sm"
                                onClick={(e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  void (async () => {
                                    const ok = await spotifyControl("play_context", {
                                      uri: spotifyContextUri("album", a.id, a.uri),
                                      deviceId: spotifyEffectiveDeviceId || undefined,
                                    });
                                    if (ok) {
                                      addSpotifyRecentItem({
                                        kind: "album",
                                        id: a.id ?? a.uri ?? a.name ?? String(Date.now()),
                                        name: a.name ?? "Unknown album",
                                        subtitle: `Album · ${
                                          a.artists
                                            ?.map((x) => x.name)
                                            .filter(Boolean)
                                            .join(", ") ?? "Unknown artist"
                                        }`,
                                        imageUrl: a.images?.[0]?.url,
                                        uri: spotifyContextUri("album", a.id, a.uri),
                                      });
                                      setSpotifyPickOpen(false);
                                    }
                                  })();
                                }}
                              >
                                Play
                              </button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null}
                    {spotifySearchResults.tracks.length > 0 ? (
                      <section>
                        <h4 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-slate-400 sm:text-sm">
                          Songs
                        </h4>
                        <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          {spotifySearchResults.tracks.map((t) => (
                      <li
                        key={`tp-${t.id}`}
                        className="flex items-center gap-3 rounded-xl border border-slate-800 bg-slate-900/60 p-2.5"
                      >
                        {t.album?.images?.[0]?.url ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={t.album.images[0].url}
                            alt=""
                            className="h-14 w-14 shrink-0 rounded-md object-cover shadow-md"
                          />
                        ) : (
                          <div className="h-14 w-14 shrink-0 rounded-md border border-slate-800 bg-slate-900" />
                        )}
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-base font-medium text-white sm:text-lg">
                            {t.name ?? "Unknown track"}
                          </p>
                          <p className="truncate text-sm text-slate-400">
                            {t.artists
                              ?.map((a) => a.name)
                              .filter(Boolean)
                              .join(", ") ?? "Unknown artist"}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          <button
                            type="button"
                            className="rounded-md p-2.5 text-slate-300 hover:bg-slate-800 hover:text-white"
                            aria-label="Add to queue"
                            title="Add to queue"
                            onClick={() =>
                              void spotifyControl("queue_track", {
                                uri: t.uri,
                                deviceId: spotifyEffectiveDeviceId || undefined,
                              })
                            }
                          >
                            <svg
                              aria-hidden
                              viewBox="0 0 24 24"
                              className="h-5 w-5"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="1.8"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            >
                              <path d="M5 12h10M12 5v14" />
                            </svg>
                          </button>
                          <button
                            type="button"
                            className="flex h-11 w-11 items-center justify-center rounded-md bg-emerald-500 text-white shadow-lg hover:bg-emerald-400"
                            aria-label="Play"
                            title="Play"
                            onClick={() =>
                              void (async () => {
                                const ok = await spotifyControl("play_track", {
                                  uri: t.uri,
                                  deviceId: spotifyEffectiveDeviceId || undefined,
                                });
                                if (ok) {
                                  addSpotifyRecentItem({
                                    kind: "track",
                                    id: t.id ?? t.uri ?? t.name ?? String(Date.now()),
                                    name: t.name ?? "Unknown track",
                                    subtitle:
                                      t.artists
                                        ?.map((a) => a.name)
                                        .filter(Boolean)
                                        .join(", ") ?? "Unknown artist",
                                    imageUrl: t.album?.images?.[0]?.url,
                                    uri: t.uri,
                                  });
                                  setSpotifyPickOpen(false);
                                }
                              })()
                            }
                          >
                            <svg
                              aria-hidden
                              viewBox="0 0 24 24"
                              className="ml-0.5 h-5 w-5"
                              fill="currentColor"
                            >
                              <path d="M8 5v14l11-7z" />
                            </svg>
                          </button>
                        </div>
                      </li>
                          ))}
                        </ul>
                      </section>
                    ) : null}
                  </div>
                )
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
    <OnekoLoadingCue
      active={boardPollBusy}
      mode={status === null ? "boot" : "refresh"}
    />
  </>
  );
});
