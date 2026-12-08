"use client";

import { useEffect } from "react";
import {
  PWA_SPLASH_FADE_MS,
  PWA_SPLASH_MAX_MS,
  detectPwaMobileViewport,
  detectPwaStandalone,
  pwaSplashLeaveDelayMs,
  shouldShowPwaLogoSplash,
} from "@/lib/pwa-splash";

const ATTR = "data-fb-splash";

/**
 * Dismisses the first-paint logo splash after a short branded beat.
 * Eligibility is decided before paint by the inline boot script in root layout
 * (`html[data-fb-splash="pending"]`); this only animates leave + cleanup.
 */
export function PwaSplashController() {
  useEffect(() => {
    const root = document.documentElement;
    const marked = root.getAttribute(ATTR);
    if (marked !== "pending" && marked !== "leaving") {
      // Boot script skipped us (browser tab / desktop). Still strip any stale mark.
      if (marked) root.removeAttribute(ATTR);
      return;
    }

    // Defense in depth if the boot script raced a viewport resize.
    if (
      !shouldShowPwaLogoSplash({
        standalone: detectPwaStandalone(window),
        mobileViewport: detectPwaMobileViewport(window),
      })
    ) {
      root.removeAttribute(ATTR);
      return;
    }

    const startedAt = performance.now();
    let readyAt: number | null = null;
    let leaveTimer = 0;
    let fadeTimer = 0;
    let left = false;

    const finish = () => {
      if (left) return;
      left = true;
      root.removeAttribute(ATTR);
    };

    const beginLeave = () => {
      if (left || root.getAttribute(ATTR) === "leaving") return;
      root.setAttribute(ATTR, "leaving");
      fadeTimer = window.setTimeout(finish, PWA_SPLASH_FADE_MS);
    };

    const scheduleLeave = () => {
      if (leaveTimer) window.clearTimeout(leaveTimer);
      const delay = pwaSplashLeaveDelayMs({
        startedAt,
        readyAt,
        now: performance.now(),
      });
      leaveTimer = window.setTimeout(beginLeave, delay);
    };

    const markReady = () => {
      if (readyAt != null) return;
      readyAt = performance.now();
      scheduleLeave();
    };

    // Hard cap even if ready never fires.
    scheduleLeave();
    const maxTimer = window.setTimeout(() => {
      if (readyAt == null) readyAt = performance.now();
      beginLeave();
    }, PWA_SPLASH_MAX_MS);

    // Two frames after paint ≈ shell committed; also settle on load for slow images.
    let raf1 = 0;
    let raf2 = 0;
    raf1 = window.requestAnimationFrame(() => {
      raf2 = window.requestAnimationFrame(markReady);
    });
    if (document.readyState === "complete") {
      markReady();
    } else {
      window.addEventListener("load", markReady, { once: true });
    }

    return () => {
      window.clearTimeout(leaveTimer);
      window.clearTimeout(fadeTimer);
      window.clearTimeout(maxTimer);
      window.cancelAnimationFrame(raf1);
      window.cancelAnimationFrame(raf2);
      window.removeEventListener("load", markReady);
    };
  }, []);

  return null;
}

/** Static splash markup — visibility gated by `html[data-fb-splash]`. */
export function PwaSplashMarkup() {
  return (
    <div id="fb-pwa-splash" role="presentation" aria-hidden="true">
      <div className="fb-pwa-splash-inner">
        {/* eslint-disable-next-line @next/next/no-img-element -- static first-paint brand asset */}
        <img
          className="fb-pwa-splash-logo"
          src="/familyboard/logo-128.png"
          width={96}
          height={96}
          alt=""
          decoding="async"
        />
        <p className="fb-pwa-splash-name">FamilyBoard</p>
      </div>
    </div>
  );
}

/** Inline boot: mark splash before React hydrates (must stay sync with helpers). */
export const PWA_SPLASH_BOOT_SCRIPT = `(function(){try{var n=window.navigator;var s=window.matchMedia("(display-mode: standalone)").matches||n.standalone===true;var m=window.matchMedia("(max-width: 767px)").matches;if(s&&m)document.documentElement.setAttribute("data-fb-splash","pending");}catch(e){}})();`;
