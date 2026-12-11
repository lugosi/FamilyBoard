import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  PWA_SPLASH_MAX_MS,
  PWA_SPLASH_MIN_MS,
  pwaSplashLeaveDelayMs,
  shouldShowPwaLogoSplash,
} from "../src/lib/pwa-splash.ts";

describe("shouldShowPwaLogoSplash", () => {
  it("only shows for installed mobile PWAs", () => {
    assert.equal(
      shouldShowPwaLogoSplash({ standalone: true, mobileViewport: true }),
      true,
    );
    assert.equal(
      shouldShowPwaLogoSplash({ standalone: true, mobileViewport: false }),
      false,
    );
    assert.equal(
      shouldShowPwaLogoSplash({ standalone: false, mobileViewport: true }),
      false,
    );
    assert.equal(
      shouldShowPwaLogoSplash({ standalone: false, mobileViewport: false }),
      false,
    );
  });
});

describe("pwaSplashLeaveDelayMs", () => {
  it("waits out the min beat when ready is instant", () => {
    const delay = pwaSplashLeaveDelayMs({
      startedAt: 0,
      readyAt: 10,
      now: 10,
      minMs: PWA_SPLASH_MIN_MS,
      maxMs: PWA_SPLASH_MAX_MS,
    });
    assert.equal(delay, PWA_SPLASH_MIN_MS - 10);
  });

  it("leaves immediately once min beat and ready have both passed", () => {
    const delay = pwaSplashLeaveDelayMs({
      startedAt: 0,
      readyAt: 100,
      now: PWA_SPLASH_MIN_MS + 50,
      minMs: PWA_SPLASH_MIN_MS,
      maxMs: PWA_SPLASH_MAX_MS,
    });
    assert.equal(delay, 0);
  });

  it("caps at max when ready never arrives", () => {
    const delay = pwaSplashLeaveDelayMs({
      startedAt: 0,
      readyAt: null,
      now: 200,
      minMs: PWA_SPLASH_MIN_MS,
      maxMs: PWA_SPLASH_MAX_MS,
    });
    assert.equal(delay, PWA_SPLASH_MAX_MS - 200);
  });

  it("leaves immediately when ready arrives after the min beat", () => {
    const delay = pwaSplashLeaveDelayMs({
      startedAt: 0,
      readyAt: PWA_SPLASH_MAX_MS - 50,
      now: PWA_SPLASH_MAX_MS - 50,
      minMs: PWA_SPLASH_MIN_MS,
      maxMs: PWA_SPLASH_MAX_MS,
    });
    assert.equal(delay, 0);
  });

  it("caps a long min-remain against the hard max", () => {
    const delay = pwaSplashLeaveDelayMs({
      startedAt: 0,
      readyAt: 0,
      now: 0,
      minMs: 5000,
      maxMs: 1000,
    });
    assert.equal(delay, 1000);
  });
});
