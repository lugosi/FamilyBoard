import { getBackgroundGoogleRedirectUri } from "./app-url";
import { tickAgentMonitors } from "./agent-monitors";
import { areAgentMonitorsEnabled, listAgentMonitors } from "./agent-monitors-store";
import { syncCatDietHistory } from "./cat-diet-history";
import { tickDailyBrief } from "./daily-brief";
import { readDailyBriefStore } from "./daily-brief-store";
import { isGeminiConfigured } from "./gemini";
import { scanInboxToTodos } from "./gmail";
import { readGoogleTokens } from "./google";
import { getCatlinkConfig } from "./catlink";
import { getPetlibroConfig } from "./petlibro";
import {
  getPresenceProbeIntervalMs,
  isPresenceProbeEnabled,
  tickPresenceProbe,
} from "./presence-probe";
import { presenceConfigured } from "./presence";
import {
  getNestPresenceHeatTickMs,
  isNestPresenceHeatEnvAllowed,
  tickNestPresenceHeat,
} from "./nest-presence-heat";
import { readPresenceHeatStore } from "./nest-presence-heat-store";
import { startSlackBot } from "./slack-bot";

const g = globalThis as typeof globalThis & { __familyboardBackground?: boolean };

/** 0 disables. */
export function getInboxAutoScanMinutes(): number {
  const min = Number(process.env.GMAIL_AUTO_SCAN_MINUTES);
  return Number.isFinite(min) && min >= 1 ? Math.floor(min) : 0;
}

function startInboxAutoScan(): void {
  const minutes = getInboxAutoScanMinutes();
  if (!minutes) return;
  const run = async () => {
    try {
      if (!isGeminiConfigured() || !(await readGoogleTokens())?.refresh_token) return;
      const result = await scanInboxToTodos(getBackgroundGoogleRedirectUri(), {
        addTodos: false,
      });
      if (result.scanned > 0) {
        const events = result.events.filter((e) => e.ok).length;
        console.log(
          `[inbox] auto-scan: ${result.scanned} email(s), ${result.added.length} todo(s), ${events} event(s)`,
        );
      }
    } catch (e) {
      console.warn("[inbox] auto-scan failed:", e instanceof Error ? e.message : e);
    }
  };
  setInterval(() => void run(), minutes * 60_000);
  console.log(`[inbox] auto-scan every ${minutes} min`);
}

function startDailyBriefTicker(): void {
  // Morning brief runs via agent-monitors (built-in Scheduled check). This
  // ticker stays for boot logging + API compatibility; tickDailyBrief is a no-op.
  const run = () => void tickDailyBrief();
  setTimeout(run, 8_000);
  void readDailyBriefStore().then((s) => {
    console.log(
      `[daily-brief] managed by Scheduled checks · store ${s.enabled ? "on" : "off"} · ${String(s.hour).padStart(2, "0")}:${String(s.minute).padStart(2, "0")} ${s.timeZone} · Slack ${s.slackUserIds.length}`,
    );
  });
}

function startCatDietHistoryTicker(): void {
  const tickMs = 60 * 60 * 1000;
  const run = async () => {
    try {
      if (!(await getPetlibroConfig()) && !(await getCatlinkConfig())) return;
      const row = await syncCatDietHistory();
      if (row) {
        console.log(`[cat-diet] synced ${row.dateKey}`);
      }
    } catch (e) {
      console.warn("[cat-diet] sync failed:", e instanceof Error ? e.message : e);
    }
  };
  setInterval(() => void run(), tickMs);
  setTimeout(() => void run(), 20_000);
  console.log("[cat-diet] history sync hourly when Petlibro/CatLink linked");
}

function startAgentMonitorsTicker(): void {
  const tickMs = 60_000;
  const run = () => void tickAgentMonitors();
  setInterval(run, tickMs);
  setTimeout(run, 12_000);
  void (async () => {
    if (!areAgentMonitorsEnabled()) {
      console.log("[agent-monitors] disabled (AGENT_MONITORS_ENABLED=0)");
      return;
    }
    const list = await listAgentMonitors();
    const on = list.filter((m) => m.enabled).length;
    console.log(`[agent-monitors] ticker · ${on}/${list.length} enabled`);
  })();
}

function startPresenceProbeTicker(): void {
  if (!isPresenceProbeEnabled()) {
    console.log("[presence] in-app probe disabled (PRESENCE_PROBE_ENABLED=0)");
    return;
  }
  const tickMs = getPresenceProbeIntervalMs();
  const run = async () => {
    try {
      await tickPresenceProbe();
    } catch (e) {
      console.warn("[presence] probe failed:", e instanceof Error ? e.message : e);
    }
  };
  setInterval(() => void run(), tickMs);
  setTimeout(() => void run(), 18_000);
  void presenceConfigured().then((ready) => {
    console.log(
      `[presence] in-app Wi‑Fi probe every ${Math.round(tickMs / 1000)}s` +
        (ready ? " · mappings present" : " · waiting for Settings IP mappings"),
    );
  });
}

function startNestPresenceHeatTicker(): void {
  const tickMs = getNestPresenceHeatTickMs();
  const run = async () => {
    try {
      await tickNestPresenceHeat();
    } catch (e) {
      console.warn(
        "[nest-presence-heat] tick failed:",
        e instanceof Error ? e.message : e,
      );
    }
  };
  setInterval(() => void run(), tickMs);
  setTimeout(() => void run(), 28_000);
  void (async () => {
    if (!isNestPresenceHeatEnvAllowed()) {
      console.log("[nest-presence-heat] disabled (NEST_PRESENCE_HEAT_ENABLED=0)");
      return;
    }
    const { config } = await readPresenceHeatStore();
    console.log(
      `[nest-presence-heat] ticker every ${Math.round(tickMs / 1000)}s · ` +
        (config.enabled ? "enabled" : "enabled:false (kill-switch until Master turns on)"),
    );
  })();
}

export function startBackgroundJobs(): void {
  if (g.__familyboardBackground) return;
  g.__familyboardBackground = true;
  startSlackBot();
  startInboxAutoScan();
  startDailyBriefTicker();
  startAgentMonitorsTicker();
  startCatDietHistoryTicker();
  startPresenceProbeTicker();
  startNestPresenceHeatTicker();
}
