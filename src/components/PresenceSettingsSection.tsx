"use client";

import { useCallback, useEffect, useState } from "react";

type PresencePersonRow = {
  personPath: string;
  name: string;
  ip: string | null;
};

const FIELD_LABEL =
  "text-sm font-medium uppercase tracking-wide text-slate-300 sm:text-base";

const INPUT =
  "w-full rounded-md border border-slate-700 bg-slate-950/70 px-3 py-2 text-base text-slate-100 sm:text-lg";

export function PresenceSettingsSection() {
  const [people, setPeople] = useState<PresencePersonRow[]>([]);
  const [wikiConfigured, setWikiConfigured] = useState(true);
  const [draftIps, setDraftIps] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/presence/devices");
      const data = (await res.json()) as {
        people?: PresencePersonRow[];
        wikiConfigured?: boolean;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not load presence mappings");
        return;
      }
      const rows = data.people ?? [];
      setPeople(rows);
      setWikiConfigured(data.wikiConfigured !== false);
      const drafts: Record<string, string> = {};
      for (const p of rows) {
        drafts[p.personPath] = p.ip ?? "";
      }
      setDraftIps(drafts);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  async function save() {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const devices = people.map((p) => {
        const raw = (draftIps[p.personPath] ?? "").trim();
        return {
          personPath: p.personPath,
          ip: raw === "" || /^none$/i.test(raw) ? null : raw,
        };
      });
      const res = await fetch("/api/presence/devices", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ devices }),
      });
      const data = (await res.json()) as {
        people?: PresencePersonRow[];
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Save failed");
        return;
      }
      const rows = data.people ?? [];
      setPeople(rows);
      const drafts: Record<string, string> = {};
      for (const p of rows) {
        drafts[p.personPath] = p.ip ?? "";
      }
      setDraftIps(drafts);
      setNotice("Saved");
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  }

  const dirty = people.some(
    (p) => (draftIps[p.personPath] ?? "").trim() !== (p.ip ?? ""),
  );

  return (
    <div className="space-y-2">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={FIELD_LABEL}>Who&apos;s home</p>
          <p className="text-xs text-slate-400 sm:text-sm">
            Map each wiki person to a reserved phone IP, or leave blank for None.
            Turn off Private Wi‑Fi Address on the home SSID. FamilyBoard probes
            these IPs on the LAN (same path as Hue).
          </p>
        </div>
        <button
          type="button"
          className="shrink-0 rounded-md border border-slate-700 px-2 py-1 text-xs text-slate-300 hover:border-slate-500 hover:text-white"
          onClick={() => void load()}
          disabled={loading || saving}
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p className="text-sm text-slate-400">Loading people…</p>
      ) : !wikiConfigured ? (
        <p className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-slate-400">
          Wiki is not configured, so there are no people pages to map. Set{" "}
          <code className="text-slate-300">WIKILM_GITHUB_TOKEN</code> first.
        </p>
      ) : people.length === 0 ? (
        <p className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-slate-400">
          No <code className="text-slate-300">people/</code> wiki pages yet.
        </p>
      ) : (
        <ul className="space-y-2">
          {people.map((p) => (
            <li
              key={p.personPath}
              className="grid grid-cols-[minmax(0,1fr)_minmax(8rem,10rem)] items-center gap-2"
            >
              <label
                className="truncate text-base text-slate-100"
                htmlFor={`presence-ip-${p.personPath}`}
                title={p.personPath}
              >
                {p.name}
              </label>
              <input
                id={`presence-ip-${p.personPath}`}
                className={INPUT}
                inputMode="decimal"
                placeholder="None"
                autoComplete="off"
                spellCheck={false}
                value={draftIps[p.personPath] ?? ""}
                onChange={(e) =>
                  setDraftIps((prev) => ({
                    ...prev,
                    [p.personPath]: e.target.value,
                  }))
                }
                aria-label={`IP for ${p.name}`}
              />
            </li>
          ))}
        </ul>
      )}

      {people.length > 0 && wikiConfigured ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            disabled={!dirty || saving}
            onClick={() => void save()}
          >
            {saving ? "Saving…" : "Save mappings"}
          </button>
          {notice ? (
            <span className="text-xs text-emerald-300 sm:text-sm">{notice}</span>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <p className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">
          {error}
        </p>
      ) : null}
    </div>
  );
}
