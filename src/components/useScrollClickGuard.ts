"use client";

import { useEffect, useRef, type RefObject } from "react";

const MOVE_PX = 10;
/** How long after a scroll/drag to ignore synthesized clicks. */
const CLICK_SUPPRESS_MS = 450;

type Options = {
  /**
   * Fires when the column is mid-scroll / mid-drag (true) and after the
   * suppress window settles (false). Use to defer poll-driven setState.
   */
  onBusyChange?: (busy: boolean) => void;
  /** When false, tear down listeners (e.g. calendar column unmounted). Default true. */
  enabled?: boolean;
};

/**
 * Dense widget columns: a finger scroll often ends with a browser-synthesized
 * click on whatever button is under the finger (Hue toggle, Nest ±, Clean…).
 * Track movement + scroll and kill those clicks in the capture phase.
 */
export function useScrollClickGuard(
  ref: RefObject<HTMLElement | null>,
  opts?: Options,
) {
  const onBusyChangeRef = useRef(opts?.onBusyChange);
  const enabled = opts?.enabled ?? true;

  useEffect(() => {
    onBusyChangeRef.current = opts?.onBusyChange;
  }, [opts?.onBusyChange]);

  useEffect(() => {
    if (!enabled) return;
    const root = ref.current;
    if (!root) return;

    let startX = 0;
    let startY = 0;
    let moved = false;
    let suppressUntil = 0;
    let settleTimer: number | null = null;
    let busy = false;

    const setBusy = (next: boolean) => {
      if (busy === next) return;
      busy = next;
      onBusyChangeRef.current?.(next);
    };

    const armSuppress = () => {
      suppressUntil = Date.now() + CLICK_SUPPRESS_MS;
      setBusy(true);
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      settleTimer = window.setTimeout(() => {
        settleTimer = null;
        if (Date.now() >= suppressUntil) setBusy(false);
      }, CLICK_SUPPRESS_MS + 30);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      startX = e.clientX;
      startY = e.clientY;
      moved = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (moved) return;
      // Hovering the mouse across the column is not a drag. Without this,
      // every mouse click within 450ms of moving onto a widget is eaten.
      if (e.buttons === 0) return;
      if (Math.hypot(e.clientX - startX, e.clientY - startY) < MOVE_PX) return;
      moved = true;
      armSuppress();
    };

    const onPointerCancel = () => {
      // Browser often cancels the pointer when it takes over for scrolling.
      moved = true;
      armSuppress();
    };

    const onScroll = () => {
      moved = true;
      armSuppress();
    };

    const onClickCapture = (e: MouseEvent) => {
      if (!moved && Date.now() >= suppressUntil) return;
      e.preventDefault();
      e.stopPropagation();
      moved = false;
    };

    // Also block the rare touch→click path some WebViews still emit.
    const onTouchEndCapture = () => {
      if (!moved && Date.now() >= suppressUntil) return;
      // Don't preventDefault here (breaks intentional control endings); only
      // mark so the following click is dropped.
      suppressUntil = Date.now() + CLICK_SUPPRESS_MS;
    };

    root.addEventListener("pointerdown", onPointerDown, true);
    root.addEventListener("pointermove", onPointerMove, true);
    root.addEventListener("pointercancel", onPointerCancel, true);
    root.addEventListener("scroll", onScroll, { passive: true });
    root.addEventListener("click", onClickCapture, true);
    root.addEventListener("touchend", onTouchEndCapture, true);

    return () => {
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      if (busy) onBusyChangeRef.current?.(false);
      root.removeEventListener("pointerdown", onPointerDown, true);
      root.removeEventListener("pointermove", onPointerMove, true);
      root.removeEventListener("pointercancel", onPointerCancel, true);
      root.removeEventListener("scroll", onScroll);
      root.removeEventListener("click", onClickCapture, true);
      root.removeEventListener("touchend", onTouchEndCapture, true);
    };
  }, [ref, enabled]);
}
