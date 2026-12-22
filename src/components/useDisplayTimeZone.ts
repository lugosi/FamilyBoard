"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  FAMILY_TIME_ZONE,
  getBrowserTimeZoneServerSnapshot,
  getBrowserTimeZoneSnapshot,
  getPreferFamilyTimeZoneServerSnapshot,
  getPreferFamilyTimeZoneSnapshot,
  isFamilyDisplayZone,
  resolveDisplayTimeZone,
  setPreferFamilyTimeZone,
  subscribeDisplayTimeZone,
} from "@/lib/display-timezone";

export function useDisplayTimeZone() {
  const preferFamily = useSyncExternalStore(
    subscribeDisplayTimeZone,
    getPreferFamilyTimeZoneSnapshot,
    getPreferFamilyTimeZoneServerSnapshot,
  );
  const browserZone = useSyncExternalStore(
    subscribeDisplayTimeZone,
    getBrowserTimeZoneSnapshot,
    getBrowserTimeZoneServerSnapshot,
  );
  const browserInFamily = isFamilyDisplayZone(browserZone);
  const setPreferFamily = useCallback((value: boolean) => {
    setPreferFamilyTimeZone(value);
  }, []);

  // Traveling: default to this device’s zone unless Pacific is pinned.
  // At home, always Pacific so the wall clock matches the family calendar.
  const displayTimeZone = browserInFamily
    ? FAMILY_TIME_ZONE
    : resolveDisplayTimeZone(preferFamily);
  /** Show My time / Pacific whenever the device is away from Pacific. */
  const showTimeZoneSwitch = !browserInFamily;

  return {
    preferFamily: browserInFamily ? true : preferFamily,
    setPreferFamily,
    displayTimeZone,
    familyTimeZone: FAMILY_TIME_ZONE,
    browserTimeZone: browserZone,
    browserInFamily,
    showPacificToggle: showTimeZoneSwitch,
    showTimeZoneSwitch,
  };
}
