"use client";

import { useCallback, useEffect, useState } from "react";
import { fbBtnSecondarySm } from "@/lib/ui-buttons";

const STRAVA_MEMBER_KEY = "familyboard-strava-member";
const FIELD_LABEL =
  "text-sm font-medium uppercase tracking-wide text-slate-300 sm:text-base";
const sideBtn = fbBtnSecondarySm;

type PersonalContextLinkInfo = {
  linked: boolean;
  hint: string;
};

type StravaActor = {
  accountKey: string;
  linked: boolean;
  migratedFrom: string[];
  slackUserId?: string | null;
  peoplePath?: string | null;
};

type AuthIntegrations = {
  slackConfigured?: boolean;
  stravaConfigured?: boolean;
  stravaAccounts?: { accountKey: string; displayName: string; athleteName?: string }[];
  stravaActor?: StravaActor | null;
  stravaAliases?: Record<string, string>;
  stravaRedirectUri?: string;
  stravaCallbackDomain?: string;
  stravaTrainingSkillInWiki?: boolean;
  wikilmGithubConfigured?: boolean;
  publicAppUrl?: string | null;
  signedInGoogle?: { email: string; name: string } | null;
  personalContextLink?: PersonalContextLinkInfo | null;
};

type SlackSnapshot = {
  configured?: boolean;
  team?: string;
  botName?: string;
  bot?: {
    running: boolean;
    connected: boolean;
    connectedAt?: string | null;
  };
};

function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "never";
  const sec = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec}s ago`;
  if (sec < 3600) return `${Math.round(sec / 60)}m ago`;
  return `${Math.round(sec / 3600)}h ago`;
}

function boardMemberSlug(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * Account / integration setup that used to live under AI → Tools:
 * Strava link (+ legacy Who am I), Slack bot status, training skill seed.
 */
export function SettingsIntegrationsSection() {
  const [status, setStatus] = useState<AuthIntegrations | null>(null);
  const [slack, setSlack] = useState<SlackSnapshot | null>(null);
  const [stravaMember, setStravaMember] = useState(() => {
    try {
      return localStorage.getItem(STRAVA_MEMBER_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetch("/api/auth/status", { signal });
      if (!res.ok) return;
      const json = (await res.json()) as AuthIntegrations;
      if (signal?.aborted) return;
      setStatus(json);

      if (json.slackConfigured) {
        const slackRes = await fetch("/api/slack", { signal });
        if (slackRes.ok) {
          setSlack((await slackRes.json()) as SlackSnapshot);
        } else {
          setSlack(null);
        }
      } else {
        setSlack(null);
      }
    } catch {
      /* Settings still works without integrations metadata. */
    }
  }, []);

  useEffect(() => {
    const ac = new AbortController();
    const t = window.setTimeout(() => {
      void refresh(ac.signal);
    }, 0);
    return () => {
      window.clearTimeout(t);
      ac.abort();
    };
  }, [refresh]);

  const showStrava = Boolean(status?.stravaConfigured);
  const showSlack = status != null;

  if (!showStrava && !showSlack) return null;

  return (
    <section className="space-y-5 border-t border-slate-800 pt-8">
      <div className="space-y-1">
        <h2 className="text-base font-semibold tracking-tight text-white sm:text-lg">
          Integrations
        </h2>
        <p className="text-sm leading-relaxed text-slate-400">
          Link Strava and check Slack bot status. Scheduled checks stay under AI → Schedules.
        </p>
      </div>

      {error ? (
        <p className="rounded-lg border border-amber-700/60 bg-amber-950/30 px-3 py-2 text-sm text-amber-200">
          {error}
        </p>
      ) : null}
      {note ? (
        <p className="rounded-lg border border-slate-700 bg-slate-900/60 px-3 py-2 text-sm text-slate-200">
          {note}
        </p>
      ) : null}

      {showStrava ? (
        <section className="space-y-3 rounded-lg border border-slate-800 bg-slate-950/40 p-3">
          <h3 className={FIELD_LABEL}>Strava</h3>
          <p className="text-sm leading-relaxed text-slate-400">
            {status?.signedInGoogle
              ? "Signed-in accounts use your Google email as the Strava key. Existing Slack or board links are aliased so you do not need to re-authorize."
              : "Each person links their own account. Pick who you are on this display, then connect."}
          </p>
          {status?.stravaCallbackDomain ? (
            <p className="text-xs leading-relaxed text-slate-500">
              If Link opens Strava with <span className="text-rose-300">Bad Request</span>, set
              Strava → My API Application →{" "}
              <span className="text-slate-300">Authorization Callback Domain</span> to{" "}
              <code className="rounded bg-slate-950 px-1 text-sky-200">
                {status.stravaCallbackDomain}
              </code>{" "}
              (host only — no https://, no path). Full redirect used:{" "}
              <code className="break-all rounded bg-slate-950 px-1 text-slate-400">
                {status.stravaRedirectUri}
              </code>
              {!status.publicAppUrl ? (
                <>
                  {" "}
                  Tip: set <code className="text-slate-300">PUBLIC_APP_URL</code> to your board’s
                  public URL so the redirect host stays stable.
                </>
              ) : null}
            </p>
          ) : null}

          {status?.signedInGoogle ? (
            <>
              <p className="text-sm text-slate-300">
                Your key:{" "}
                <code className="rounded bg-slate-950 px-1 text-sky-200">
                  {status.stravaActor?.accountKey ??
                    `email:${status.signedInGoogle.email.toLowerCase()}`}
                </code>
                {status.stravaActor?.linked ? (
                  <span className="ml-2 text-emerald-400">linked</span>
                ) : (
                  <span className="ml-2 text-slate-500">not linked</span>
                )}
              </p>
              {(status.stravaActor?.migratedFrom?.length ?? 0) > 0 ? (
                <p className="text-xs text-slate-500">
                  Aliased from{" "}
                  {status.stravaActor!.migratedFrom.map((k) => (
                    <code key={k} className="mr-1 rounded bg-slate-950 px-1">
                      {k}
                    </code>
                  ))}
                </p>
              ) : null}
              {!status.stravaActor?.linked &&
              status.personalContextLink &&
              !status.personalContextLink.linked ? (
                <p className="text-xs leading-relaxed text-amber-200/90">
                  {status.personalContextLink.hint}
                </p>
              ) : null}
              <div className="flex flex-wrap gap-2">
                <a
                  className={`${sideBtn} inline-flex no-underline`}
                  href={`/api/auth/strava?email=${encodeURIComponent(status.signedInGoogle.email)}&name=${encodeURIComponent(status.signedInGoogle.name || status.signedInGoogle.email)}&return=${encodeURIComponent("/")}`}
                >
                  {status.stravaActor?.linked ? "Re-link Strava" : "Link Strava"}
                </a>
                {status.stravaActor?.linked ? (
                  <button
                    type="button"
                    className={sideBtn}
                    onClick={() => {
                      const account =
                        status.stravaActor?.accountKey ??
                        `email:${status.signedInGoogle!.email.toLowerCase()}`;
                      void (async () => {
                        await fetch("/api/auth/strava/logout", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ account }),
                        });
                        void refresh();
                      })();
                    }}
                  >
                    Unlink
                  </button>
                ) : null}
              </div>
            </>
          ) : (
            <>
              <label className="block text-sm text-slate-300">
                Who am I?
                <input
                  className="mt-1 w-full rounded-md border border-slate-700 bg-slate-950 px-3 py-2 text-base text-white outline-none focus:border-slate-400"
                  placeholder="e.g. maya"
                  value={stravaMember}
                  onChange={(e) => {
                    const v = e.target.value;
                    setStravaMember(v);
                    try {
                      if (v.trim()) localStorage.setItem(STRAVA_MEMBER_KEY, v.trim());
                      else localStorage.removeItem(STRAVA_MEMBER_KEY);
                    } catch {
                      /* ignore */
                    }
                  }}
                  list="settings-strava-member-suggestions"
                />
              </label>
              <datalist id="settings-strava-member-suggestions">
                {(status?.stravaAccounts ?? [])
                  .filter((a) => a.accountKey.startsWith("board:"))
                  .map((a) => (
                    <option key={a.accountKey} value={a.accountKey.slice(6)} />
                  ))}
              </datalist>
              <div className="flex flex-wrap gap-2">
                <a
                  className={`${sideBtn} inline-flex no-underline`}
                  href={
                    stravaMember.trim()
                      ? `/api/auth/strava?member=${encodeURIComponent(stravaMember.trim())}&name=${encodeURIComponent(stravaMember.trim())}&return=${encodeURIComponent("/")}`
                      : undefined
                  }
                  aria-disabled={!stravaMember.trim()}
                  onClick={(e) => {
                    if (!stravaMember.trim()) e.preventDefault();
                  }}
                >
                  Link Strava
                </a>
                {stravaMember.trim() &&
                ((status?.stravaAccounts ?? []).some(
                  (a) => a.accountKey === `board:${boardMemberSlug(stravaMember)}`,
                ) ||
                  Boolean(
                    status?.stravaAliases?.[`board:${boardMemberSlug(stravaMember)}`],
                  )) ? (
                  <button
                    type="button"
                    className={sideBtn}
                    onClick={() => {
                      const id = boardMemberSlug(stravaMember);
                      void (async () => {
                        await fetch("/api/auth/strava/logout", {
                          method: "POST",
                          headers: { "Content-Type": "application/json" },
                          body: JSON.stringify({ account: `board:${id}` }),
                        });
                        void refresh();
                      })();
                    }}
                  >
                    Unlink
                  </button>
                ) : null}
              </div>
            </>
          )}

          {status?.wikilmGithubConfigured ? (
            <div className="rounded-md border border-slate-800 bg-slate-950/50 px-3 py-2 text-sm text-slate-400">
              {status.stravaTrainingSkillInWiki ? (
                <p>
                  Training skill is in the wiki as{" "}
                  <code className="text-slate-300">skills/strava-training.md</code>.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <p className="flex-1">
                    Add the 30-day training analysis skill to the wiki (one click — no copy/paste).
                  </p>
                  <button
                    type="button"
                    className={sideBtn}
                    disabled={busy === "strava-skill"}
                    onClick={() => {
                      void (async () => {
                        setBusy("strava-skill");
                        setError(null);
                        try {
                          const res = await fetch("/api/wiki/control", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({ action: "ensure_strava_training_skill" }),
                          });
                          const json = (await res.json()) as {
                            status?: string;
                            path?: string;
                            error?: string;
                          };
                          if (!res.ok) throw new Error(json.error || `Failed (${res.status})`);
                          setNote(
                            json.status === "created"
                              ? `Added ${json.path ?? "skills/strava-training.md"} to the wiki`
                              : `Wiki already has ${json.path ?? "skills/strava-training.md"}`,
                          );
                          void refresh();
                        } catch (e) {
                          setError(e instanceof Error ? e.message : "Could not add skill");
                        } finally {
                          setBusy(null);
                        }
                      })();
                    }}
                  >
                    {busy === "strava-skill" ? "Adding…" : "Add skill to wiki"}
                  </button>
                </div>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Link the family wiki to auto-install the training skill under{" "}
              <code className="text-slate-400">skills/</code>.
            </p>
          )}

          {(status?.stravaAccounts ?? []).length > 0 ? (
            <ul className="space-y-1 text-sm text-slate-400">
              {(status?.stravaAccounts ?? []).map((a) => (
                <li key={a.accountKey}>
                  {a.displayName}
                  {a.athleteName ? ` · ${a.athleteName}` : ""}{" "}
                  <span className="text-slate-600">({a.accountKey})</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-2" aria-label="Slack">
        <h3 className={FIELD_LABEL}>Slack</h3>
        {!status?.slackConfigured ? (
          <p className="text-sm text-slate-400">
            Set <code className="text-slate-200">SLACK_BOT_TOKEN</code> +{" "}
            <code className="text-slate-200">SLACK_APP_TOKEN</code>.
          </p>
        ) : !slack ? (
          <p className="text-sm text-slate-500">Loading…</p>
        ) : (
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
            <dt className="text-slate-500">Workspace</dt>
            <dd className="text-slate-100">{slack.team || "—"}</dd>
            <dt className="text-slate-500">Bot</dt>
            <dd className="text-slate-100">{slack.botName ? `@${slack.botName}` : "—"}</dd>
            <dt className="text-slate-500">Connected</dt>
            <dd className={slack.bot?.connected ? "text-slate-100" : "text-amber-200"}>
              {slack.bot?.connected
                ? `yes · ${timeAgo(slack.bot.connectedAt)}`
                : slack.bot?.running
                  ? "reconnecting…"
                  : "no"}
            </dd>
          </dl>
        )}
      </section>
    </section>
  );
}
