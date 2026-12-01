"use client";

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

type PwaState = {
  deferredPrompt: BeforeInstallPromptEvent | null;
  installed: boolean;
  isIosSafari: boolean;
};

let pwaState: PwaState = {
  deferredPrompt: null,
  installed: false,
  isIosSafari: false,
};

const listeners = new Set<() => void>();

function emitPwaState() {
  for (const fn of listeners) fn();
}

function subscribePwaState(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function getPwaSnapshot(): PwaState {
  return pwaState;
}

const SERVER_SNAPSHOT: PwaState = {
  deferredPrompt: null,
  installed: false,
  isIosSafari: false,
};

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const nav = window.navigator as Navigator & { standalone?: boolean };
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    nav.standalone === true
  );
}

function detectIosSafari(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1);
  if (!isIos) return false;
  // Exclude Chrome/Firefox/Edge on iOS where Share → Add to Home Screen still works in iOS 16.4+,
  // so showing the Share hint is actually useful on any iOS browser.
  return true;
}

/**
 * Mounts once at the app root to register `/sw.js` and capture `beforeinstallprompt`
 * so the Install card works anywhere in the app.
 */
export function PwaRegistrar() {
  useEffect(() => {
    const syncDisplayMode = () => {
      const installed = detectStandalone();
      const isIosSafari = detectIosSafari();
      if (pwaState.installed !== installed || pwaState.isIosSafari !== isIosSafari) {
        pwaState = { ...pwaState, installed, isIosSafari };
        emitPwaState();
      }
    };

    syncDisplayMode();

    const mq = window.matchMedia("(display-mode: standalone)");
    mq.addEventListener("change", syncDisplayMode);

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      pwaState = {
        ...pwaState,
        deferredPrompt: event as BeforeInstallPromptEvent,
      };
      emitPwaState();
    };

    const onAppInstalled = () => {
      pwaState = {
        ...pwaState,
        deferredPrompt: null,
        installed: true,
      };
      emitPwaState();
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Non-fatal on HTTP LAN dev origins or restricted browsers.
      });
    }

    return () => {
      mq.removeEventListener("change", syncDisplayMode);
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  return null;
}

export function usePwaInstall() {
  const state = useSyncExternalStore(
    subscribePwaState,
    getPwaSnapshot,
    () => SERVER_SNAPSHOT,
  );
  const [prompting, setPrompting] = useState(false);

  const triggerInstall = useCallback(async () => {
    const ev = pwaState.deferredPrompt;
    if (!ev) return false;
    setPrompting(true);
    try {
      await ev.prompt();
      const choice = await ev.userChoice;
      pwaState = {
        ...pwaState,
        deferredPrompt: null,
        installed: choice.outcome === "accepted" || pwaState.installed,
      };
      emitPwaState();
      return choice.outcome === "accepted";
    } catch {
      return false;
    } finally {
      setPrompting(false);
    }
  }, []);

  return {
    canPrompt: Boolean(state.deferredPrompt),
    installed: state.installed,
    isIosSafari: state.isIosSafari,
    prompting,
    triggerInstall,
  };
}

export function PwaInstallCard({ compact = false }: { compact?: boolean }) {
  const { canPrompt, installed, isIosSafari, prompting, triggerInstall } =
    usePwaInstall();

  return (
    <div
      className={
        compact
          ? "space-y-2 rounded-lg border border-slate-800 bg-slate-950/50 p-3"
          : "space-y-2 rounded-md border border-slate-800 bg-slate-900/40 p-3"
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-white sm:text-base">
            Install on phone
          </p>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-400 sm:text-sm">
            {installed
              ? "Running in standalone app mode."
              : canPrompt
                ? "Add FamilyBoard to your home screen for a full-screen mobile app."
                : isIosSafari
                  ? "In Safari, tap Share then “Add to Home Screen” for a full-screen app."
                  : "Use your browser’s “Add to Home Screen” or “Install app” menu to launch full screen."}
          </p>
        </div>
        {installed ? (
          <span className="shrink-0 rounded-full border border-emerald-700/70 bg-emerald-950/60 px-2.5 py-1 text-xs font-semibold text-emerald-200">
            Installed
          </span>
        ) : canPrompt ? (
          <button
            type="button"
            disabled={prompting}
            onClick={() => void triggerInstall()}
            className="shrink-0 rounded-md bg-sky-600 px-3 py-2 text-sm font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {prompting ? "Installing…" : "Install"}
          </button>
        ) : null}
      </div>
    </div>
  );
}
