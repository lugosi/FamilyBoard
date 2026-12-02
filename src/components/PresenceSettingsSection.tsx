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
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState("");
  const [newIp, setNewIp] = useState("");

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
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Could not load presence mappings");
        return;
      }
      applyRows(data.people ?? []);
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

  async function save(rows: PresencePersonRow[], ips: Record<string, string>) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const devices = rows.map((p) => {
        const raw = (ips[p.personPath] ?? "").trim();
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
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || "Save failed");
        return false;
      }
      applyRows(data.people ?? []);
      setNotice("Saved");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setSaving(false);
    }
  }

  async function addPerson() {
    const name = newName.trim();
    if (!name) {
      setError("Enter a name");
      return;
    }
    const ipRaw = newIp.trim();
    const nextRows = [
      ...people,
      {
        personPath: `local/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
        name,
        ip: ipRaw || null,
      },
    ];
    const nextIps = {
      ...draftIps,
      [`local/${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`]: ipRaw,
    };
    // Prefer server-normalized path from save response.
    const ok = await save(
      nextRows.map((p) => ({
        ...p,
        personPath: p.personPath.startsWith("local/")
          ? p.personPath
          : p.personPath,
      })),
      nextIps,
    );
    if (ok) {
      setNewName("");
      setNewIp("");
      setAdding(false);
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
            Assign a reserved phone IP (or leave blank for None). Add people by
            name here — wiki topic pages (cats, relationships, bike fit) are not
            listed. Person wiki pages with <code className="text-slate-300">slack:</code>{" "}
            or <code className="text-slate-300">presence: true</code> also appear.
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
      ) : people.length === 0 ? (
        <p className="rounded-lg border border-slate-700 bg-slate-950/50 px-3 py-2 text-sm text-slate-400">
          Nobody mapped yet. Use <span className="text-slate-200">Add person</span>{" "}
          for each family phone.
        </p>
      ) : (
        <ul className="space-y-2">
          {people.map((p) => (
            <li
              key={p.personPath}
              className="grid grid-cols-[minmax(0,1fr)_minmax(8rem,10rem)_auto] items-center gap-2"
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
              <button
                type="button"
                className="rounded-md px-2 py-1 text-xs text-slate-400 hover:bg-slate-800 hover:text-rose-300"
                title={`Remove ${p.name}`}
                onClick={() => {
                  const next = people.filter((x) => x.personPath !== p.personPath);
                  const nextIps = { ...draftIps };
                  delete nextIps[p.personPath];
                  void save(next, nextIps);
                }}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}

      {adding ? (
        <div className="grid gap-2 rounded-lg border border-slate-700 bg-slate-950/40 p-2 sm:grid-cols-[minmax(0,1fr)_minmax(8rem,10rem)_auto_auto]">
          <input
            className={INPUT}
            placeholder="Name"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            aria-label="Person name"
          />
          <input
            className={INPUT}
            inputMode="decimal"
            placeholder="IP (optional)"
            value={newIp}
            onChange={(e) => setNewIp(e.target.value)}
            aria-label="Phone IP"
          />
          <button
            type="button"
            className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            disabled={saving || !newName.trim()}
            onClick={() => void addPerson()}
          >
            Add
          </button>
          <button
            type="button"
            className="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-300"
            onClick={() => {
              setAdding(false);
              setNewName("");
              setNewIp("");
            }}
          >
            Cancel
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="rounded-md border border-slate-700 px-3 py-1.5 text-sm text-slate-200 hover:border-slate-500"
          onClick={() => setAdding(true)}
          disabled={loading || saving}
        >
          Add person
        </button>
      )}

      {people.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <button
            type="button"
            className="rounded-md bg-sky-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-sky-500 disabled:opacity-50"
            disabled={!dirty || saving}
            onClick={() => void save(people, draftIps)}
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
