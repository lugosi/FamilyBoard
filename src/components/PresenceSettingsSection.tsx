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
  const [draftIps, setDraftIps] = useState<Record<string, string>>({});
  const [membersPageFound, setMembersPageFound] = useState(true);
  const [membersPath, setMembersPath] = useState("people/members.md");
  const [wikiConfigured, setWikiConfigured] = useState(true);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const applyRows = useCallback((rows: PresencePersonRow[]) => {
    setPeople(rows);
    const drafts: Record<string, string> = {};
    for (const p of rows) {
      drafts[p.personPath] = p.ip ?? "";
    }
    setDraftIps(drafts);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/presence/devices");
      const data = (await res.json()) as {
        people?: PresencePersonRow[];
        wikiConfigured?: boolean;
        membersPageFound?: boolean;
        membersPath?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not load presence mappings");
        return;
      }
      applyRows(data.people ?? []);
      setWikiConfigured(data.wikiConfigured !== false);
      setMembersPageFound(data.membersPageFound !== false);
      if (data.membersPath) setMembersPath(data.membersPath);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, [applyRows]);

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
          name: p.name,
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
        membersPageFound?: boolean;
        membersPath?: string;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Save failed");
        return;
      }
      applyRows(data.people ?? []);
      if (data.membersPageFound != null) setMembersPageFound(data.membersPageFound);
      if (data.membersPath) setMembersPath(data.membersPath);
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
            Household-shared map (not per Sign-In user). Members come from wiki{" "}
            <code className="text-slate-300">{membersPath}</code>. Assign each a
            reserved phone IP (blank = None). Turn off Private Wi‑Fi Address on
            the home SSID.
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
        <p className="text-sm text-slate-400">Loading…</p>
      ) : !wikiConfigured ? (
        <p className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-slate-400">
          Wiki is not configured. Set{" "}
          <code className="text-slate-300">WIKILM_GITHUB_TOKEN</code> first.
        </p>
      ) : !membersPageFound ? (
        <p className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-slate-400">
          Missing{" "}
          <code className="text-slate-300">{membersPath}</code>. Add family
          members there as{" "}
          <code className="text-slate-300">- **Hugo**: Parent</code> lines (see
          the page template), then Refresh.
        </p>
      ) : people.length === 0 ? (
        <p className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-slate-400">
          No members parsed from{" "}
          <code className="text-slate-300">{membersPath}</code>. Use bullets like{" "}
          <code className="text-slate-300">- **Hugo**: Parent</code>.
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

      {people.length > 0 ? (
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
