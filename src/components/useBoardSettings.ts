"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BoardSettings,
  BoardThemeId,
  GeminiThinkingLevel,
} from "@/lib/board-settings";
import { themeMetaColor } from "@/lib/mobile-nav";
import { useDocumentVisible } from "@/components/useDocumentVisible";

export type BoardSettingsSnapshot = {
  settings: BoardSettings;
  effectiveGeminiModel: string;
  envGeminiModel: string | null;
  defaultGeminiModel: string;
  effectiveGeminiThinkingLevel: GeminiThinkingLevel | null;
  envGeminiThinkingLevel: string | null;
  geminiThinkingLevels: readonly {
    id: GeminiThinkingLevel;
    label: string;
    note: string;
  }[];
  supportedGeminiThinkingLevels: readonly GeminiThinkingLevel[];
  geminiConfigured: boolean;
  geminiModels: readonly { id: string; label: string; note: string }[];
  themes: readonly {
    id: BoardThemeId;
    label: string;
    swatch: { surface: string; accent: string };
  }[];
  /** shared = wall/unlocked household; personal = this Google Sign-In user. */
  settingsScope?: "shared" | "personal";
};

const REFRESH_MS = 60_000;

export function useBoardSettings(opts?: { enabled?: boolean }) {
  const enabled = opts?.enabled ?? true;
  const documentVisible = useDocumentVisible();
  const pollsActive = enabled && documentVisible;
  const [snapshot, setSnapshot] = useState<BoardSettingsSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/settings", { signal });
      if (!res.ok || signal?.aborted || savingRef.current) return;
      setSnapshot((await res.json()) as BoardSettingsSnapshot);
    } catch {
      /* keep last known settings */
    }
  }, []);

  useEffect(() => {
    if (!pollsActive) return;
    const ac = new AbortController();
    const first = window.setTimeout(() => void refresh(ac.signal), 0);
    const id = window.setInterval(() => void refresh(ac.signal), REFRESH_MS);
    return () => {
      ac.abort();
      window.clearTimeout(first);
      window.clearInterval(id);
    };
  }, [pollsActive, refresh]);

  const theme = snapshot?.settings.theme;
  useEffect(() => {
    // Only the visible board (or Settings) owns document theme — avoid fighting while parked.
    if (!enabled || !theme) return;
    document.documentElement.dataset.theme = theme;
    const color = themeMetaColor(theme);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = color;
  }, [enabled, theme]);

  const update = useCallback(
    async (patch: Partial<BoardSettings>) => {
      const previous = snapshot;
      if (previous) {
        setSnapshot({
          ...previous,
          settings: { ...previous.settings, ...patch },
        });
      }
      savingRef.current = true;
      setSaving(true);
      setError(null);
      try {
        const res = await fetch("/api/settings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        if (!res.ok) throw new Error(`Save failed (${res.status})`);
        setSnapshot((await res.json()) as BoardSettingsSnapshot);
      } catch (e) {
        setSnapshot(previous);
        setError(e instanceof Error ? e.message : "Save failed");
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
    },
    [snapshot],
  );

  return { snapshot, settings: snapshot?.settings ?? null, error, saving, update };
}
