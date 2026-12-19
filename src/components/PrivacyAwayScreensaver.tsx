"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useBoardSettings } from "@/components/useBoardSettings";
import { useDocumentVisible } from "@/components/useDocumentVisible";

/**
 * When privacyAwayScreensaver is on and Who’s home reports nobody present,
 * cover the desktop / wall board with a swarm of wandering Oneko cats. Type
 * 0000 to unlock manually if presence detection is wrong (clears once someone
 * is home again). Phone viewports (same max-width 767px split as AppShell)
 * never show the cover, including a desktop window narrowed to phone width
 * and an installed phone PWA.
 */

/** Phone vs desktop split used by AppShell, Board, and the PWA splash. */
const PHONE_VIEWPORT_MQ = "(max-width: 767px)";

const SPRITE = 32;
const CAT_COUNT = 12;
const SPEED_MIN = 1.4;
const SPEED_MAX = 3.2;
const PRESENCE_POLL_MS = 15_000;
const UNLOCK_CODE = "0000";
const DIGIT_IDLE_RESET_MS = 2_500;

type Cat = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  frame: number;
  el: HTMLDivElement | null;
};

type PresenceLite = {
  configured?: boolean;
  homeCount?: number;
};

const RUN_SPRITES: Record<string, [number, number][]> = {
  N: [
    [-1, -2],
    [-1, -3],
  ],
  NE: [
    [0, -2],
    [0, -3],
  ],
  E: [
    [-3, 0],
    [-3, -1],
  ],
  SE: [
    [-5, -1],
    [-5, -2],
  ],
  S: [
    [-6, -3],
    [-7, -2],
  ],
  SW: [
    [-5, -3],
    [-6, -1],
  ],
  W: [
    [-4, -2],
    [-4, -3],
  ],
  NW: [
    [-1, 0],
    [-1, -1],
  ],
};

function facingFromVelocity(vx: number, vy: number): keyof typeof RUN_SPRITES {
  const mag = Math.hypot(vx, vy) || 1;
  const nx = vx / mag;
  const ny = vy / mag;
  let dir = "";
  dir += ny < -0.35 ? "N" : "";
  dir += ny > 0.35 ? "S" : "";
  dir += nx < -0.35 ? "W" : "";
  dir += nx > 0.35 ? "E" : "";
  const key = (dir || "E") as keyof typeof RUN_SPRITES;
  return RUN_SPRITES[key] ? key : "E";
}

function setCatSprite(el: HTMLDivElement, facing: keyof typeof RUN_SPRITES, frame: number) {
  const frames = RUN_SPRITES[facing];
  const sprite = frames[frame % frames.length]!;
  el.style.backgroundPosition = `${sprite[0] * SPRITE}px ${sprite[1] * SPRITE}px`;
}

function randomSpeed() {
  return SPEED_MIN + Math.random() * (SPEED_MAX - SPEED_MIN);
}

function randomHeading(): { vx: number; vy: number } {
  const angle = Math.random() * Math.PI * 2;
  const speed = randomSpeed();
  return { vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed };
}

function subscribePhoneViewport(onChange: () => void) {
  const mq = window.matchMedia(PHONE_VIEWPORT_MQ);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function getPhoneViewport() {
  return window.matchMedia(PHONE_VIEWPORT_MQ).matches;
}

/** True on the board’s phone layout. SSR assumes phone so the cover cannot flash. */
function usePhoneViewport(): boolean {
  return useSyncExternalStore(
    subscribePhoneViewport,
    getPhoneViewport,
    () => true,
  );
}

export function PrivacyAwayScreensaver() {
  const { snapshot } = useBoardSettings();
  const enabled = Boolean(snapshot?.settings.privacyAwayScreensaver);
  const documentVisible = useDocumentVisible();
  const phoneViewport = usePhoneViewport();
  const [presence, setPresence] = useState<PresenceLite | null>(null);
  const [manualUnlock, setManualUnlock] = useState(false);
  const layerRef = useRef<HTMLDivElement>(null);
  const digitBufRef = useRef("");
  const digitTimerRef = useRef(0);

  useEffect(() => {
    if (!enabled || !documentVisible) return;
    const ac = new AbortController();
    const poll = async () => {
      try {
        const res = await fetch("/api/presence", { signal: ac.signal });
        if (!res.ok || ac.signal.aborted) return;
        const next = (await res.json()) as PresenceLite;
        setPresence(next);
        // Someone home again → drop a prior 0000 unlock for the next empty house.
        if ((next.homeCount ?? 0) > 0) setManualUnlock(false);
      } catch {
        /* keep last */
      }
    };
    void poll();
    const id = window.setInterval(() => void poll(), PRESENCE_POLL_MS);
    return () => {
      ac.abort();
      window.clearInterval(id);
    };
  }, [enabled, documentVisible]);

  const away =
    enabled &&
    !phoneViewport &&
    Boolean(presence?.configured) &&
    (presence?.homeCount ?? 1) === 0 &&
    !manualUnlock;

  useEffect(() => {
    if (!away) {
      digitBufRef.current = "";
      return;
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const key = e.key;
      if (!/^[0-9]$/.test(key)) {
        digitBufRef.current = "";
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      digitBufRef.current = (digitBufRef.current + key).slice(-UNLOCK_CODE.length);
      if (digitTimerRef.current) window.clearTimeout(digitTimerRef.current);
      digitTimerRef.current = window.setTimeout(() => {
        digitBufRef.current = "";
        digitTimerRef.current = 0;
      }, DIGIT_IDLE_RESET_MS);
      if (digitBufRef.current === UNLOCK_CODE) {
        digitBufRef.current = "";
        setManualUnlock(true);
      }
    }
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (digitTimerRef.current) window.clearTimeout(digitTimerRef.current);
    };
  }, [away]);

  useEffect(() => {
    if (!away) return;
    const layer = layerRef.current;
    if (!layer) return;

    const cats: Cat[] = [];
    const nodes: HTMLDivElement[] = [];
    const w = () => window.innerWidth;
    const h = () => window.innerHeight;

    for (let i = 0; i < CAT_COUNT; i++) {
      const el = document.createElement("div");
      el.setAttribute("aria-hidden", "true");
      el.style.cssText = [
        "position:absolute",
        `width:${SPRITE}px`,
        `height:${SPRITE}px`,
        "pointer-events:none",
        "image-rendering:pixelated",
        "background-image:url(/oneko.gif)",
        "background-repeat:no-repeat",
        "will-change:left,top",
      ].join(";");
      layer.appendChild(el);
      nodes.push(el);
      const heading = randomHeading();
      cats.push({
        x: SPRITE + Math.random() * Math.max(1, w() - 2 * SPRITE),
        y: SPRITE + Math.random() * Math.max(1, h() - 2 * SPRITE),
        vx: heading.vx,
        vy: heading.vy,
        frame: Math.floor(Math.random() * 8),
        el,
      });
    }

    let raf = 0;
    let last = 0;
    let running = true;

    function tick(ts: number) {
      if (!running) return;
      if (!last) last = ts;
      const dt = Math.min(48, ts - last);
      last = ts;
      // ~10 sprite fps
      const stepFrames = dt > 90 ? 2 : 1;
      const iw = w();
      const ih = h();
      for (const cat of cats) {
        if (!cat.el) continue;
        cat.x += cat.vx * (dt / 16);
        cat.y += cat.vy * (dt / 16);
        if (cat.x < 8 || cat.x > iw - 8) {
          cat.vx *= -1;
          cat.x = Math.min(Math.max(8, cat.x), iw - 8);
        }
        if (cat.y < 8 || cat.y > ih - 8) {
          cat.vy *= -1;
          cat.y = Math.min(Math.max(8, cat.y), ih - 8);
        }
        // Occasional heading jitter so paths don't look mechanical.
        if (Math.random() < 0.008) {
          const next = randomHeading();
          cat.vx = next.vx;
          cat.vy = next.vy;
        }
        cat.frame += stepFrames;
        const facing = facingFromVelocity(cat.vx, cat.vy);
        setCatSprite(cat.el, facing, Math.floor(cat.frame / 3));
        cat.el.style.left = `${cat.x - SPRITE / 2}px`;
        cat.el.style.top = `${cat.y - SPRITE / 2}px`;
      }
      raf = window.requestAnimationFrame(tick);
    }

    raf = window.requestAnimationFrame(tick);

    function onResize() {
      const iw = w();
      const ih = h();
      for (const cat of cats) {
        cat.x = Math.min(Math.max(8, cat.x), iw - 8);
        cat.y = Math.min(Math.max(8, cat.y), ih - 8);
      }
    }
    window.addEventListener("resize", onResize);

    return () => {
      running = false;
      window.cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      for (const el of nodes) el.remove();
    };
  }, [away]);

  if (!away) return null;

  return (
    <div
      className="fixed inset-0 z-[80] flex flex-col bg-slate-950"
      role="dialog"
      aria-modal="true"
      aria-label="Privacy screensaver — house is empty"
    >
      <div ref={layerRef} className="absolute inset-0 overflow-hidden" aria-hidden />
      <div className="pointer-events-none relative z-10 mt-auto flex flex-col items-center gap-2 px-4 pb-8 text-center">
        <p className="text-sm font-medium tracking-wide text-slate-400 sm:text-base">
          Nobody home
        </p>
        <p className="text-xs text-slate-600 sm:text-sm">
          Type <span className="font-mono text-slate-500">0000</span> to unlock if
          that&apos;s wrong
        </p>
      </div>
    </div>
  );
}
