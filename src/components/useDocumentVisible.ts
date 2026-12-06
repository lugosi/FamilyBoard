"use client";

import { useSyncExternalStore } from "react";

function subscribeDocumentVisible(onChange: () => void) {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

function getDocumentVisible() {
  return document.visibilityState === "visible";
}

/**
 * True when this tab/screen is visible. Wall boards stay visible; background
 * tabs and screen-off phones go false so polls/RAF can park.
 */
export function useDocumentVisible(): boolean {
  return useSyncExternalStore(
    subscribeDocumentVisible,
    getDocumentVisible,
    () => true,
  );
}
