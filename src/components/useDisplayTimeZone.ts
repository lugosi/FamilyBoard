"use client";

import { useCallback, useEffect, useState } from "react";
import {
  FAMILY_TIME_ZONE,
  isBrowserInFamilyTimeZone,
  readPreferFamilyTimeZone,
  resolveDisplayTimeZone,
  writePreferFamilyTimeZone,
} from "@/lib/display-timezone";

export function useDisplayTimeZone() {
  const [preferFamily, setPreferFamilyState] = useState(false);
  const [browserInFamily, setBrowserInFamily] = useState(true);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setPreferFamilyState(readPreferFamilyTimeZone());
      setBrowserInFamily(isBrowserInFamilyTimeZone());
      setReady(true);
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const setPreferFamily = useCallback((value: boolean) => {
    writePreferFamilyTimeZone(value);
    setPreferFamilyState(value);
  }, []);

  // Until localStorage/browser zone are read, keep Pacific (home default; avoids SSR UTC flash).
  const displayTimeZone = ready
    ? resolveDisplayTimeZone(preferFamily)
    : FAMILY_TIME_ZONE;
  /** Show the Pacific toggle whenever the browser isn't already on family time, or the user forced Pacific. */
  const showPacificToggle = ready && (!browserInFamily || preferFamily);

  return {
    ready,
    preferFamily,
    setPreferFamily,
    displayTimeZone,
    familyTimeZone: FAMILY_TIME_ZONE,
    browserInFamily,
    showPacificToggle,
  };
}
