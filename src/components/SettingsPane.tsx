"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  BoardSettings,
  BoardThemeId,
  GeminiThinkingLevel,
  NightEndRule,
  NightStartRule,
} from "@/lib/board-settings";
import {
  clampGeminiThinkingLevel,
  geminiThinkingLevelsForModel,
  nightWindowFromSettings,
  resolveGeminiModelId,
} from "@/lib/board-settings";
import { formatTimeInZone, shortTimeZoneName } from "@/lib/display-timezone";
import { TimeZoneSwitch } from "@/components/TimeZoneSwitch";
import { nightModeStatusText } from "@/lib/weather";
import { PwaInstallCard } from "@/components/PwaManager";
import { PresenceSettingsSection } from "@/components/PresenceSettingsSection";
import { SettingsIntegrationsSection } from "@/components/SettingsIntegrationsSection";
import { useBoardSettings } from "@/components/useBoardSettings";
import { useDisplayTimeZone } from "@/components/useDisplayTimeZone";
import { clearUxActor, setUxActor, trackUx } from "@/lib/ux-client";

const FIELD_LABEL =
  "text-sm font-medium uppercase tracking-wide text-slate-300 sm:text-base";

type PersonalContextLinkInfo = {
  linked: boolean;
  email: string;
  peoplePath: string | null;
  slackUserId: string | null;
  folder: string | null;
  incompletePeople: { peoplePath: string; title: string; missing: "email" | "slack" }[];
  hint: string;
};

type UnlockSessionInfo = {
  googleSignInConfigured: boolean;
  signedInGoogle: { email: string; name: string } | null;
  personalContextLink: PersonalContextLinkInfo | null;
};

export function GearIcon({ className }: { className: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}

export function SettingsPane({ onClose }: { onClose: () => void }) {
  const { snapshot, error, saving, update } = useBoardSettings();
  const displayTz = useDisplayTimeZone();
  const settings = snapshot?.settings;
  const defaultLabel =
    snapshot?.geminiModels.find((m) => m.id === snapshot.defaultGeminiModel)
      ?.label ?? snapshot?.defaultGeminiModel;

  const [unlockSession, setUnlockSession] = useState<UnlockSessionInfo | null>(
    null,
  );
  const [signingOut, setSigningOut] = useState(false);
  const [signOutError, setSignOutError] = useState<string | null>(null);
  const [clockNow, setClockNow] = useState(() => new Date());
  const [sunTimes, setSunTimes] = useState<{
    sunrise?: string;
    sunset?: string;
    timeZone?: string;
  }>({});

  const loadUnlockSession = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/status");
      if (!res.ok) return;
      const data = (await res.json()) as {
        googleSignInConfigured?: boolean;
        signedInGoogle?: { email?: string; name?: string } | null;
        personalContextLink?: PersonalContextLinkInfo | null;
        chatSessionsEnabled?: boolean;
      };
      const signedIn = data.signedInGoogle;
      setUnlockSession({
        googleSignInConfigured: Boolean(data.googleSignInConfigured),
        signedInGoogle:
          signedIn?.email && signedIn?.name
            ? { email: signedIn.email, name: signedIn.name }
            : null,
        personalContextLink: data.personalContextLink ?? null,
      });
      setUxActor({
        email: signedIn?.email ?? null,
        signedIn: Boolean(signedIn?.email),
        wall: Boolean(signedIn?.email && data.chatSessionsEnabled),
      });
    } catch {
      /* Settings still works without unlock metadata. */
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadUnlockSession();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadUnlockSession]);

  useEffect(() => {
    const id = window.setInterval(() => setClockNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    fetch("/api/weather", { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          json: {
            sunriseToday?: string;
            sunsetToday?: string;
            timezone?: string;
          } | null,
        ) => {
          if (!json || ac.signal.aborted) return;
          setSunTimes({
            sunrise: json.sunriseToday,
            sunset: json.sunsetToday,
            timeZone:
              json.timezone && json.timezone !== "auto"
                ? json.timezone
                : undefined,
          });
        },
      )
      .catch(() => {
        /* optional for night status copy */
      });
    return () => ac.abort();
  }, []);

  const nightWindow = useMemo(
    () =>
      nightWindowFromSettings(
        settings ?? {
          nightStartRule: "later",
          nightStartTime: "22:00",
          nightEndRule: "earlier",
          nightEndTime: "07:00",
        },
      ),
    [settings],
  );

  const nightStatus = nightModeStatusText(
    clockNow,
    sunTimes.sunrise,
    sunTimes.sunset,
    nightWindow,
    settings?.nightMode ?? true,
    sunTimes.timeZone,
  );

  const displayTimeZoneLabel = shortTimeZoneName(
    clockNow,
    displayTz.displayTimeZone,
  );

  async function signOut() {
    setSignOutError(null);
    setSigningOut(true);
    try {
      trackUx("auth.signout", {});
      const res = await fetch("/api/auth/signout", { method: "POST" });
      if (!res.ok) {
        setSignOutError("Could not sign out. Try again.");
        setSigningOut(false);
        return;
      }
      clearUxActor();
      window.location.assign("/unlock");
    } catch {
      setSignOutError("Could not sign out. Try again.");
      setSigningOut(false);
    }
  }

  function onChange(patch: Partial<BoardSettings>) {
    void update(patch);
  }

  const showSignOut =
    unlockSession != null && unlockSession.googleSignInConfigured;

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-slate-950 text-slate-100"
      role="dialog"
      aria-modal="true"
      aria-label="Settings"
    >
      <header className="flex shrink-0 items-center gap-3 border-b border-slate-800 px-4 py-3 sm:px-6">
        <button
          type="button"
          className="inline-flex h-9 items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900/80 px-2.5 text-sm font-medium text-slate-200 hover:border-slate-500 hover:text-white"
          onClick={onClose}
          aria-label="Close settings"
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
            <path d="M15 18l-6-6 6-6" />
          </svg>
          Back
        </button>
        <div className="flex min-w-0 items-center gap-2">
          <GearIcon className="h-5 w-5 shrink-0 text-slate-300" />
          <h1 className="truncate text-lg font-semibold tracking-tight text-white sm:text-xl">
            Settings
          </h1>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain">
        <div className="mx-auto w-full max-w-2xl space-y-8 px-4 py-6 sm:px-6 sm:py-8">
          {!snapshot || !settings ? (
            <p className="text-base text-slate-400 sm:text-lg">
              Loading settings…
            </p>
          ) : (
            <>
              <section className="space-y-5">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold tracking-tight text-white sm:text-lg">
                    {snapshot.settingsScope === "personal"
                      ? "Your settings"
                      : "Wall display settings"}
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-400">
                    {snapshot.settingsScope === "personal"
                      ? unlockSession?.signedInGoogle?.email
                        ? `Theme, night mode, and widget layout save for ${unlockSession.signedInGoogle.email}. Other people keep their own.`
                        : "Theme, night mode, and widget layout save for your Google account. Other people keep their own."
                      : "These are the shared wall board defaults (theme, night mode, widget layout). Personal Sign-In accounts keep their own copies."}
                  </p>
                </div>

                {displayTz.showTimeZoneSwitch ? (
                  <section className="space-y-2">
                    <p className={FIELD_LABEL} id="board-pacific-tz-label">
                      Clock and calendar time
                    </p>
                    <TimeZoneSwitch
                      preferFamily={displayTz.preferFamily}
                      onPreferFamily={displayTz.setPreferFamily}
                      browserTimeZone={displayTz.browserTimeZone}
                      familyTimeZone={displayTz.familyTimeZone}
                    />
                    <p className="text-xs text-slate-400 sm:text-sm">
                      {displayTz.preferFamily
                        ? `Showing Pacific (${displayTimeZoneLabel}), ${formatTimeInZone(clockNow, displayTz.familyTimeZone)}. My time is ${formatTimeInZone(clockNow, displayTz.browserTimeZone)} ${shortTimeZoneName(clockNow, displayTz.browserTimeZone)}.`
                        : `Showing my time (${displayTimeZoneLabel}). Pacific is ${formatTimeInZone(clockNow, displayTz.familyTimeZone)} ${shortTimeZoneName(clockNow, displayTz.familyTimeZone)}.`}
                    </p>
                  </section>
                ) : null}

                <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3
                        className="text-sm font-semibold tracking-tight text-white sm:text-base"
                        id="board-night-mode-label"
                      >
                        Night mode
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-400 sm:text-sm">
                        Greyscale the board on a schedule. {nightStatus}
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.nightMode}
                      aria-labelledby="board-night-mode-label"
                      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                        settings.nightMode ? "bg-sky-500" : "bg-slate-700"
                      }`}
                      onClick={() => onChange({ nightMode: !settings.nightMode })}
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
                          settings.nightMode ? "translate-x-5" : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                  {settings.nightMode ? (
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <label
                          className={FIELD_LABEL}
                          htmlFor="board-night-start-rule"
                        >
                          Starts
                        </label>
                        <select
                          id="board-night-start-rule"
                          className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-2 py-2 text-base text-slate-100"
                          value={settings.nightStartRule}
                          onChange={(e) =>
                            onChange({
                              nightStartRule: e.target.value as NightStartRule,
                            })
                          }
                        >
                          <option value="later">Sunset or later</option>
                          <option value="sun">At sunset</option>
                          <option value="clock">At a set time</option>
                        </select>
                        {settings.nightStartRule === "sun" ? null : (
                          <input
                            type="time"
                            aria-label="Night mode start time"
                            className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-2 py-2 text-base text-slate-100"
                            value={settings.nightStartTime}
                            onChange={(e) =>
                              onChange({ nightStartTime: e.target.value })
                            }
                          />
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <label
                          className={FIELD_LABEL}
                          htmlFor="board-night-end-rule"
                        >
                          Ends
                        </label>
                        <select
                          id="board-night-end-rule"
                          className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-2 py-2 text-base text-slate-100"
                          value={settings.nightEndRule}
                          onChange={(e) =>
                            onChange({
                              nightEndRule: e.target.value as NightEndRule,
                            })
                          }
                        >
                          <option value="earlier">Sunrise or earlier</option>
                          <option value="sun">At sunrise</option>
                          <option value="clock">At a set time</option>
                        </select>
                        {settings.nightEndRule === "sun" ? null : (
                          <input
                            type="time"
                            aria-label="Night mode end time"
                            className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-2 py-2 text-base text-slate-100"
                            value={settings.nightEndTime}
                            onChange={(e) =>
                              onChange({ nightEndTime: e.target.value })
                            }
                          />
                        )}
                      </div>
                    </div>
                  ) : null}
                </section>

                <section className="space-y-3 rounded-xl border border-slate-800 bg-slate-950/40 p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <h3
                        className="text-sm font-semibold tracking-tight text-white sm:text-base"
                        id="board-privacy-away-label"
                      >
                        Privacy
                      </h3>
                      <p className="mt-0.5 text-xs text-slate-400 sm:text-sm">
                        When Who&apos;s home says nobody is present, cover the
                        desktop and wall board with a cat screensaver. Phones
                        stay uncovered. Type{" "}
                        <span className="font-mono text-slate-300">0000</span> to
                        unlock if detection is wrong. Needs phone maps under
                        Household → Who&apos;s home.
                      </p>
                    </div>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={settings.privacyAwayScreensaver}
                      aria-labelledby="board-privacy-away-label"
                      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${
                        settings.privacyAwayScreensaver
                          ? "bg-sky-500"
                          : "bg-slate-700"
                      }`}
                      onClick={() =>
                        onChange({
                          privacyAwayScreensaver: !settings.privacyAwayScreensaver,
                        })
                      }
                    >
                      <span
                        className={`absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-white shadow transition-transform ${
                          settings.privacyAwayScreensaver
                            ? "translate-x-5"
                            : "translate-x-0"
                        }`}
                      />
                    </button>
                  </div>
                </section>

                <section className="space-y-1.5">
                  <p className={FIELD_LABEL}>Color theme</p>
                  <div
                    className="grid grid-cols-3 gap-2"
                    role="radiogroup"
                    aria-label="Color theme"
                  >
                    {snapshot.themes.map((t) => {
                      const active = settings.theme === t.id;
                      return (
                        <button
                          key={t.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`flex flex-col items-center gap-1.5 rounded-lg border px-2 py-2 text-sm ${
                            active
                              ? "border-sky-500 text-white"
                              : "border-slate-700 text-slate-300 hover:border-slate-500"
                          }`}
                          onClick={() =>
                            onChange({ theme: t.id as BoardThemeId })
                          }
                        >
                          <span
                            aria-hidden
                            className="flex h-8 w-full overflow-hidden rounded-md border border-white/10"
                          >
                            <span
                              className="h-full flex-[3]"
                              style={{ backgroundColor: t.swatch.surface }}
                            />
                            <span
                              className="h-full flex-1"
                              style={{ backgroundColor: t.swatch.accent }}
                            />
                          </span>
                          {t.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
              </section>

              <section className="space-y-5 border-t border-slate-800 pt-8">
                <div className="space-y-1">
                  <h2 className="text-base font-semibold tracking-tight text-white sm:text-lg">
                    Household settings
                  </h2>
                  <p className="text-sm leading-relaxed text-slate-400">
                    Shared for everyone on this board. Not keyed to whoever opens
                    Settings — Gemini model, thinking, and Who’s home stay on the
                    household files.
                  </p>
                </div>

                <section className="space-y-1.5">
                  <label className={FIELD_LABEL} htmlFor="board-gemini-model">
                    Gemini model
                  </label>
                  <select
                    id="board-gemini-model"
                    className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2.5 text-base text-slate-100 sm:text-lg"
                    value={settings.geminiModel ?? ""}
                    onChange={(e) => {
                      const geminiModel = (e.target.value ||
                        null) as BoardSettings["geminiModel"];
                      const nextModel = resolveGeminiModelId(
                        { geminiModel },
                        snapshot.envGeminiModel,
                      );
                      const saved = settings.geminiThinkingLevel;
                      const supported = geminiThinkingLevelsForModel(nextModel);
                      if (!saved || supported.includes(saved)) {
                        onChange({ geminiModel });
                        return;
                      }
                      onChange({
                        geminiModel,
                        geminiThinkingLevel:
                          clampGeminiThinkingLevel(saved, nextModel),
                      });
                    }}
                  >
                    <option value="">
                      Auto
                      {snapshot.envGeminiModel
                        ? ` (${snapshot.envGeminiModel} from server env)`
                        : ` (${defaultLabel ?? snapshot.defaultGeminiModel})`}
                    </option>
                    {snapshot.geminiModels.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} — {m.note}
                      </option>
                    ))}
                  </select>
                  <p className="text-xs text-slate-400 sm:text-sm">
                    Using{" "}
                    <code className="rounded bg-slate-800 px-1 py-0.5 text-slate-200">
                      {snapshot.effectiveGeminiModel}
                    </code>{" "}
                    for WikiLLM, Slack, and briefs.
                    {snapshot.geminiConfigured
                      ? ""
                      : " Set GEMINI_API_KEY to enable it."}
                  </p>
                </section>

                <section className="space-y-1.5">
                  <label className={FIELD_LABEL} htmlFor="board-gemini-thinking">
                    Gemini thinking
                  </label>
                  {(() => {
                    const supported =
                      snapshot.supportedGeminiThinkingLevels ??
                      geminiThinkingLevelsForModel(
                        snapshot.effectiveGeminiModel,
                      );
                    const thinkingApplies = supported.length > 0;
                    const saved = settings.geminiThinkingLevel;
                    const savedUnsupported =
                      Boolean(saved) &&
                      thinkingApplies &&
                      !supported.includes(saved as GeminiThinkingLevel);
                    const selectValue = !thinkingApplies
                      ? ""
                      : saved && supported.includes(saved)
                        ? saved
                        : (snapshot.effectiveGeminiThinkingLevel ?? "");
                    return (
                      <>
                        <select
                          id="board-gemini-thinking"
                          className="w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2.5 text-base text-slate-100 sm:text-lg disabled:opacity-60"
                          value={selectValue}
                          disabled={!thinkingApplies}
                          onChange={(e) =>
                            onChange({
                              geminiThinkingLevel: (e.target.value ||
                                null) as BoardSettings["geminiThinkingLevel"],
                            })
                          }
                        >
                          <option value="">
                            Auto
                            {snapshot.envGeminiThinkingLevel
                              ? ` (${snapshot.envGeminiThinkingLevel} from server env)`
                              : " (model default)"}
                          </option>
                          {(snapshot.geminiThinkingLevels ?? []).map((level) => {
                            const allowed = supported.includes(level.id);
                            return (
                              <option
                                key={level.id}
                                value={level.id}
                                disabled={!allowed}
                              >
                                {level.label} — {level.note}
                                {allowed ? "" : " (not on this model)"}
                              </option>
                            );
                          })}
                        </select>
                        <p className="text-xs text-slate-400 sm:text-sm">
                          {thinkingApplies ? (
                            <>
                              Using{" "}
                              <code className="rounded bg-slate-800 px-1 py-0.5 text-slate-200">
                                {snapshot.effectiveGeminiThinkingLevel ??
                                  "model default"}
                              </code>
                              {savedUnsupported
                                ? ` for this model (saved ${saved} is not supported here).`
                                : " for WikiLLM, Slack, and briefs."}{" "}
                              Higher thinking is slower and bills more output
                              tokens.
                            </>
                          ) : (
                            "This model ignores thinking level."
                          )}
                        </p>
                      </>
                    );
                  })()}
                </section>

                <PresenceSettingsSection />
              </section>

              <SettingsIntegrationsSection />

              <PwaInstallCard compact />

              {showSignOut ? (
                <section className="space-y-2 border-t border-slate-800 pt-6">
                  <p className={FIELD_LABEL}>Board unlock</p>
                  <p className="text-xs text-slate-400 sm:text-sm">
                    {unlockSession?.signedInGoogle
                      ? `Signed in as ${unlockSession.signedInGoogle.email}. Sign out clears this device’s Google Sign-In unlock and returns to the unlock screen. Household Link Google stays linked.`
                      : "Sign out clears this device’s Google Sign-In unlock and returns to the unlock screen. Household Link Google stays linked."}
                  </p>
                  {unlockSession?.signedInGoogle && unlockSession.personalContextLink ? (
                    <div
                      className={`rounded-lg border px-3 py-2 text-sm ${
                        unlockSession.personalContextLink.linked
                          ? "border-emerald-800/60 bg-emerald-950/25 text-emerald-100"
                          : "border-amber-700/60 bg-amber-950/30 text-amber-100"
                      }`}
                    >
                      <p className="font-medium">
                        {unlockSession.personalContextLink.linked
                          ? "Personal memory linked (Slack ↔ board)"
                          : "Personal memory not linked yet"}
                      </p>
                      <p className="mt-1 text-xs leading-relaxed opacity-90">
                        {unlockSession.personalContextLink.hint}
                      </p>
                      {unlockSession.personalContextLink.linked ? (
                        <ul className="mt-2 space-y-0.5 font-mono text-[11px] text-emerald-200/90">
                          <li>{unlockSession.personalContextLink.peoplePath}</li>
                          <li>slack: {unlockSession.personalContextLink.slackUserId}</li>
                          <li>{unlockSession.personalContextLink.folder}/</li>
                        </ul>
                      ) : unlockSession.personalContextLink.incompletePeople.length > 0 ? (
                        <ul className="mt-2 space-y-0.5 text-xs text-amber-200/90">
                          {unlockSession.personalContextLink.incompletePeople
                            .slice(0, 6)
                            .map((p) => (
                              <li key={p.peoplePath}>
                                {p.title}: missing{" "}
                                <code className="text-amber-100">{p.missing}:</code> on{" "}
                                <code className="text-amber-100">{p.peoplePath}</code>
                              </li>
                            ))}
                        </ul>
                      ) : null}
                    </div>
                  ) : null}
                  <button
                    type="button"
                    className="w-full rounded-md border border-slate-600 bg-slate-950/70 px-3 py-2.5 text-base font-medium text-slate-100 hover:border-slate-500 hover:bg-slate-900 disabled:opacity-60 sm:text-lg"
                    disabled={signingOut}
                    onClick={() => void signOut()}
                  >
                    {signingOut ? "Signing out…" : "Sign out"}
                  </button>
                  {signOutError ? (
                    <p className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">
                      {signOutError}
                    </p>
                  ) : null}
                </section>
              ) : null}

              {error ? (
                <p className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">
                  {error}
                </p>
              ) : saving ? (
                <p className="text-xs text-slate-500 sm:text-sm">Saving…</p>
              ) : null}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
