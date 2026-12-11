"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Honest Oneko-themed loading cue for wall / desktop Board polls.
 * Reuses /public/oneko.gif (same sheet as OnekoCat) without touching the
 * free-roaming park/idle RAF loop.
 *
 * Anti-flicker: wait SHOW_DELAY_MS before appearing; stay up at least
 * MIN_VISIBLE_MS once shown so fast Pi polls do not flash.
 */

const SPRITE = 32;
/** Delay before first paint of the cue (skips instant polls). */
const SHOW_DELAY_MS = 280;
/** Once visible, keep a beat so dismiss does not blink. */
const MIN_VISIBLE_MS = 420;

/** Run-cycle frames around the compass — reads as a soft “loading wheel”. */
const RUN_FRAMES: ReadonlyArray<readonly [number, number]> = [
  [-3, 0], // E
  [-5, -1], // SE
  [-6, -3], // S
  [-5, -3], // SW
  [-4, -2], // W
  [-1, 0], // NW
  [-1, -2], // N
  [0, -2], // NE
];

function subscribeReducedMotion(onChange: () => void) {
  const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function useDeferredBusy(active: boolean) {
  const [visible, setVisible] = useState(false);
  const shownAtRef = useRef(0);
  const visibleRef = useRef(false);

  useEffect(() => {
    let showTimer = 0;
    let hideTimer = 0;

    if (active) {
      if (visibleRef.current) return;
      showTimer = window.setTimeout(() => {
        visibleRef.current = true;
        shownAtRef.current = Date.now();
        setVisible(true);
      }, SHOW_DELAY_MS);
    } else if (visibleRef.current) {
      const remain = Math.max(
        0,
        MIN_VISIBLE_MS - (Date.now() - shownAtRef.current),
      );
      hideTimer = window.setTimeout(() => {
        visibleRef.current = false;
        setVisible(false);
      }, remain);
    }

    return () => {
      if (showTimer) window.clearTimeout(showTimer);
      if (hideTimer) window.clearTimeout(hideTimer);
    };
  }, [active]);

  return visible;
}

export function OnekoLoadingCue({
  active,
  mode,
  label,
}: {
  active: boolean;
  /** boot = empty first paint; refresh = board already has content */
  mode: "boot" | "refresh";
  label?: string;
}) {
  const visible = useDeferredBusy(active);
  const reduceMotion = useSyncExternalStore(
    subscribeReducedMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
  const [frame, setFrame] = useState(0);

  useEffect(() => {
    if (!visible || reduceMotion) return;
    const id = window.setInterval(() => {
      setFrame((n) => (n + 1) % RUN_FRAMES.length);
    }, 120);
    return () => window.clearInterval(id);
  }, [visible, reduceMotion]);

  if (!visible) return null;

  const sprite = RUN_FRAMES[reduceMotion ? 0 : frame]!;
  const text =
    label ?? (mode === "boot" ? "Loading board…" : "Updating…");

  const cat = (
    <div
      className={
        reduceMotion
          ? "fb-oneko-loading-sprite"
          : "fb-oneko-loading-sprite fb-oneko-loading-sprite--spin"
      }
      style={{
        width: SPRITE,
        height: SPRITE,
        imageRendering: "pixelated",
        backgroundImage: "url(/oneko.gif)",
        backgroundRepeat: "no-repeat",
        backgroundPosition: `${sprite[0] * SPRITE}px ${sprite[1] * SPRITE}px`,
      }}
      aria-hidden
    />
  );

  if (mode === "boot") {
    return (
      <div
        className="pointer-events-none fixed inset-0 z-[37] flex items-center justify-center bg-slate-950/45 px-4"
        role="status"
        aria-live="polite"
        aria-busy="true"
      >
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-slate-700/80 bg-slate-900/90 px-6 py-5 shadow-lg shadow-slate-950/50">
          <div className="fb-oneko-loading-ring flex h-14 w-14 items-center justify-center">
            {cat}
          </div>
          <p className="text-sm font-medium tracking-wide text-slate-200 sm:text-base">
            {text}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none fixed bottom-4 left-4 z-[37] sm:bottom-5 sm:left-5"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div className="flex items-center gap-2.5 rounded-xl border border-slate-700/80 bg-slate-900/90 px-3 py-2 shadow-lg shadow-slate-950/40">
        <div className="fb-oneko-loading-ring flex h-10 w-10 items-center justify-center">
          {cat}
        </div>
        <p className="text-sm font-medium text-slate-200 sm:text-base">{text}</p>
      </div>
    </div>
  );
}
