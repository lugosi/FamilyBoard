"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

/**
 * Classic Neko-style cat that follows the pointer (same spirit as Windows 3.x / X11 xneko).
 * Sprite + behavior adapted from oneko.js (MIT): https://github.com/adryd325/oneko.js
 * Asset: /public/oneko.gif
 *
 * Wall / Pi note: RAF only runs while the cat is moving or animating. Fully idle /
 * sleeping parks the frame loop until pointer motion. Wander is disabled until a
 * real pointer move this session, so a kiosk board never walks the sprite forever.
 */

const SPRITE = 32;
const NEKO_SPEED = 10;
/** No pointer movement for this long → treat as "not using mouse" for wander. */
const POINTER_QUIET_MS = 5_000;
const WANDER_INTERVAL_MS = 30_000;
/** While sleeping/idle with nothing to animate, wake the loop this often. */
const IDLE_PARK_MS = 1_000;

const spriteSets = {
  idle: [[-3, -3]],
  alert: [[-7, -3]],
  scratchSelf: [
    [-5, 0],
    [-6, 0],
    [-7, 0],
  ],
  scratchWallN: [
    [0, 0],
    [0, -1],
  ],
  scratchWallS: [
    [-7, -1],
    [-6, -2],
  ],
  scratchWallE: [
    [-2, -2],
    [-2, -3],
  ],
  scratchWallW: [
    [-4, 0],
    [-4, -1],
  ],
  tired: [[-3, -2]],
  sleeping: [
    [-2, 0],
    [-2, -1],
  ],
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
} as const;

type IdleName =
  | "sleeping"
  | "scratchWallN"
  | "scratchWallS"
  | "scratchWallE"
  | "scratchWallW"
  | "scratchSelf";

type SpriteKey = keyof typeof spriteSets;

function setSprite(
  el: HTMLDivElement,
  name: SpriteKey,
  frame: number,
): void {
  const frames = spriteSets[name];
  const sprite = frames[frame % frames.length]!;
  el.style.backgroundPosition = `${sprite[0] * SPRITE}px ${sprite[1] * SPRITE}px`;
}

const DESKTOP_MOTION_QUERY =
  "(prefers-reduced-motion: reduce), (max-width: 767px), (pointer: coarse)";

function subscribeDesktopMotion(onChange: () => void) {
  const mq = window.matchMedia(DESKTOP_MOTION_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

function subscribeDocumentVisible(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

export function OnekoCat({ enabled }: { enabled: boolean }) {
  const elRef = useRef<HTMLDivElement>(null);
  const rafRef = useRef<number>(0);
  const parkTimerRef = useRef<number>(0);
  // false during SSR, reduced-motion, or touch/mobile screens so server and client markup match.
  const allowMotion = useSyncExternalStore(
    subscribeDesktopMotion,
    () => !window.matchMedia(DESKTOP_MOTION_QUERY).matches,
    () => false,
  );
  const documentVisible = useSyncExternalStore(
    subscribeDocumentVisible,
    () => document.visibilityState === "visible",
    () => true,
  );

  useEffect(() => {
    if (!enabled || !allowMotion || !documentVisible) return;

    const node = elRef.current;
    if (!node) return;
    const nekoEl: HTMLDivElement = node;

    // Stay below the Board|AI tab strip so the sprite never covers chrome.
    const topMargin = 56;
    let nekoPosX = 48;
    let nekoPosY = topMargin + 24;
    let mousePosX = 0;
    let mousePosY = 0;
    let frameCount = 0;
    let idleTime = 0;
    let idleAnimation: IdleName | null = null;
    let idleAnimationFrame = 0;
    let lastFrameTimestamp: number | undefined;
    let lastPointerMs = Date.now();
    /** Wall kiosks never get a pointer — do not wander forever every 30s. */
    let sawPointer = false;
    let running = false;

    function clearPark() {
      if (parkTimerRef.current) {
        window.clearTimeout(parkTimerRef.current);
        parkTimerRef.current = 0;
      }
    }

    function stopLoop() {
      running = false;
      if (rafRef.current) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = 0;
      }
      clearPark();
    }

    function startLoop() {
      if (running) return;
      running = true;
      clearPark();
      lastFrameTimestamp = undefined;
      rafRef.current = window.requestAnimationFrame(onAnimationFrame);
    }

    function parkUntilWake(ms: number) {
      stopLoop();
      parkTimerRef.current = window.setTimeout(() => {
        parkTimerRef.current = 0;
        startLoop();
      }, ms);
    }

    function randomWanderTarget() {
      const m = 48;
      const iw = window.innerWidth;
      const ih = window.innerHeight;
      const minY = topMargin + m;
      if (iw <= 2 * m || ih <= minY + m) {
        mousePosX = iw / 2;
        mousePosY = Math.max(minY, ih / 2);
        return;
      }
      mousePosX = m + Math.random() * (iw - 2 * m);
      mousePosY = minY + Math.random() * (ih - minY - m);
    }

    function resetIdleAnimation() {
      idleAnimation = null;
      idleAnimationFrame = 0;
    }

    /** @returns true when the cat can park the RAF loop until the next wake. */
    function idle(): boolean {
      idleTime += 1;

      if (
        idleTime > 10 &&
        Math.floor(Math.random() * 200) === 0 &&
        idleAnimation == null
      ) {
        const idleChoices: IdleName[] = ["sleeping", "scratchSelf"];
        if (nekoPosX < 32) idleChoices.push("scratchWallW");
        if (nekoPosY < 32) idleChoices.push("scratchWallN");
        if (nekoPosX > window.innerWidth - 32) idleChoices.push("scratchWallE");
        if (nekoPosY > window.innerHeight - 32) idleChoices.push("scratchWallS");
        idleAnimation =
          idleChoices[Math.floor(Math.random() * idleChoices.length)]!;
      }

      switch (idleAnimation) {
        case "sleeping":
          if (idleAnimationFrame < 8) {
            setSprite(nekoEl, "tired", 0);
            break;
          }
          setSprite(nekoEl, "sleeping", Math.floor(idleAnimationFrame / 4));
          if (idleAnimationFrame > 192) resetIdleAnimation();
          break;
        case "scratchWallN":
        case "scratchWallS":
        case "scratchWallE":
        case "scratchWallW":
        case "scratchSelf":
          setSprite(nekoEl, idleAnimation, idleAnimationFrame);
          if (idleAnimationFrame > 9) resetIdleAnimation();
          break;
        default:
          setSprite(nekoEl, "idle", 0);
          return true;
      }
      idleAnimationFrame += 1;
      // Sleeping sprite only flips every few ticks — park between flips.
      if (idleAnimation === "sleeping" && idleAnimationFrame % 4 !== 0) {
        return true;
      }
      return false;
    }

    function tick() {
      frameCount += 1;
      const diffX = nekoPosX - mousePosX;
      const diffY = nekoPosY - mousePosY;
      const distance = Math.sqrt(diffX ** 2 + diffY ** 2);

      if (distance < NEKO_SPEED || distance < 48) {
        if (idle()) {
          parkUntilWake(IDLE_PARK_MS);
        }
        return;
      }

      idleAnimation = null;
      idleAnimationFrame = 0;

      if (idleTime > 1) {
        setSprite(nekoEl, "alert", 0);
        idleTime = Math.min(idleTime, 7);
        idleTime -= 1;
        return;
      }

      let direction = "";
      direction += diffY / distance > 0.5 ? "N" : "";
      direction += diffY / distance < -0.5 ? "S" : "";
      direction += diffX / distance > 0.5 ? "W" : "";
      direction += diffX / distance < -0.5 ? "E" : "";
      const facing = (direction || "E") as SpriteKey;
      setSprite(nekoEl, facing, frameCount);

      nekoPosX -= (diffX / distance) * NEKO_SPEED;
      nekoPosY -= (diffY / distance) * NEKO_SPEED;

      nekoPosX = Math.min(Math.max(16, nekoPosX), window.innerWidth - 16);
      nekoPosY = Math.min(Math.max(topMargin + 16, nekoPosY), window.innerHeight - 16);

      nekoEl.style.left = `${nekoPosX - 16}px`;
      nekoEl.style.top = `${nekoPosY - 16}px`;
    }

    function onAnimationFrame(timestamp: number) {
      if (!nekoEl.isConnected || !running) return;
      if (lastFrameTimestamp === undefined) lastFrameTimestamp = timestamp;
      if (timestamp - lastFrameTimestamp > 100) {
        lastFrameTimestamp = timestamp;
        tick();
      }
      if (running) {
        rafRef.current = window.requestAnimationFrame(onAnimationFrame);
      }
    }

    function onPointerMove(e: PointerEvent) {
      sawPointer = true;
      lastPointerMs = Date.now();
      mousePosX = e.clientX;
      mousePosY = e.clientY;
      startLoop();
    }

    nekoEl.style.left = `${nekoPosX - 16}px`;
    nekoEl.style.top = `${nekoPosY - 16}px`;
    setSprite(nekoEl, "idle", 0);

    const wanderTimer = window.setInterval(() => {
      // No wander until someone actually moved a pointer this session (skip
      // wall / Pi kiosk displays that would otherwise walk forever).
      if (!sawPointer) return;
      if (Date.now() - lastPointerMs < POINTER_QUIET_MS) return;
      randomWanderTarget();
      idleTime = 0;
      resetIdleAnimation();
      startLoop();
    }, WANDER_INTERVAL_MS);

    document.addEventListener("pointermove", onPointerMove);
    // Start parked; first wander or pointer wakes the loop.
    parkUntilWake(IDLE_PARK_MS);

    return () => {
      window.clearInterval(wanderTimer);
      document.removeEventListener("pointermove", onPointerMove);
      stopLoop();
    };
  }, [enabled, allowMotion, documentVisible]);

  if (!enabled || !allowMotion) return null;

  return (
    <div
      ref={elRef}
      className="pointer-events-none fixed select-none"
      style={{
        width: SPRITE,
        height: SPRITE,
        zIndex: 38,
        imageRendering: "pixelated",
        backgroundImage: "url(/oneko.gif)",
        backgroundRepeat: "no-repeat",
        // Avoid painting when the tab is hidden (effect also tears down).
        visibility: documentVisible ? "visible" : "hidden",
      }}
      aria-hidden
    />
  );
}
