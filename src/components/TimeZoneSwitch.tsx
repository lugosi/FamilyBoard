"use client";

import { shortTimeZoneName } from "@/lib/display-timezone";

export function TimeZoneSwitch({
  preferFamily,
  onPreferFamily,
  browserTimeZone,
  familyTimeZone,
  now = new Date(),
  compact = false,
}: {
  preferFamily: boolean;
  onPreferFamily: (value: boolean) => void;
  browserTimeZone: string;
  familyTimeZone: string;
  now?: Date;
  compact?: boolean;
}) {
  const myLabel = shortTimeZoneName(now, browserTimeZone);
  const familyLabel = shortTimeZoneName(now, familyTimeZone);
  const btn = compact
    ? "min-h-9 flex-1 rounded-md px-2.5 py-1.5 text-xs font-medium sm:text-sm"
    : "min-h-10 flex-1 rounded-md px-3 py-2 text-sm font-medium";

  return (
    <div
      className="flex w-full rounded-lg border border-slate-700 bg-slate-950/70 p-0.5"
      role="group"
      aria-label="Clock and calendar time zone"
    >
      <button
        type="button"
        className={`${btn} ${
          preferFamily
            ? "text-slate-400 hover:text-white"
            : "bg-sky-600 text-white"
        }`}
        aria-pressed={!preferFamily}
        onClick={() => onPreferFamily(false)}
      >
        My time
        <span className="ml-1 tabular-nums opacity-80">{myLabel}</span>
      </button>
      <button
        type="button"
        className={`${btn} ${
          preferFamily
            ? "bg-sky-600 text-white"
            : "text-slate-400 hover:text-white"
        }`}
        aria-pressed={preferFamily}
        onClick={() => onPreferFamily(true)}
      >
        Pacific
        <span className="ml-1 tabular-nums opacity-80">{familyLabel}</span>
      </button>
    </div>
  );
}
