import type { AgentTool } from "./agent";
import { executeCatlinkAction, getCatlinkConfig, type CatlinkAction } from "./catlink";
import { getBackgroundGoogleRedirectUri } from "./app-url";
import { fetchHouseDashboard, formatHouseDashboardText } from "./house-dashboard";
import { getNestProjectId, readGoogleTokens, requireGoogleOAuthEnv } from "./google";
import {
  controlHueArea,
  formatHueError,
  isHueConfigured,
  listHueAreas,
} from "./hue";
import {
  changeNestThermostat,
  fetchNestSdmState,
  getNestAccessToken,
} from "./nest-sdm";
import {
  getPresenceHeatStatus,
  noteManualNestHeatOverride,
  patchPresenceHeatConfig,
} from "./nest-presence-heat";
import {
  OCCUPANCY_BUCKETS,
  type OccupancyBucket,
} from "./nest-presence-heat-format";
import {
  ThermostatError,
  applyPlanToState,
  listThermostats,
  modeLabel,
} from "./nest-thermostat";
import { readSpotifyTokens, requireSpotifyOAuthEnv, spotifyApiFetch } from "./spotify";
import { playSpotifyContext } from "./spotify-play";

const str = (v: unknown): string | undefined =>
  typeof v === "string" && v.trim() ? v.trim() : undefined;
const bool = (v: unknown): boolean | undefined =>
  typeof v === "boolean" ? v : v === "true" ? true : v === "false" ? false : undefined;

const CATLINK_ACTIONS = new Set<CatlinkAction>([
  "clean_now",
  "refill_litter",
  "change_bag",
  "reset_bin",
]);

async function isSpotifyReady(): Promise<boolean> {
  try {
    requireSpotifyOAuthEnv();
  } catch {
    return false;
  }
  return Boolean((await readSpotifyTokens())?.refresh_token);
}

async function isNestReady(): Promise<boolean> {
  try {
    requireGoogleOAuthEnv();
  } catch {
    return false;
  }
  if (!getNestProjectId()) return false;
  return Boolean((await readGoogleTokens())?.refresh_token);
}

async function isCatlinkReady(): Promise<boolean> {
  return Boolean(await getCatlinkConfig());
}

export async function deviceToolsAvailable(): Promise<{
  hue: boolean;
  spotify: boolean;
  catlink: boolean;
  nest: boolean;
}> {
  const [hue, spotify, catlink, nest] = await Promise.all([
    isHueConfigured(),
    isSpotifyReady(),
    isCatlinkReady(),
    isNestReady(),
  ]);
  return { hue, spotify, catlink, nest };
}

export function buildDeviceTools(ready: {
  hue: boolean;
  spotify: boolean;
  catlink: boolean;
  nest: boolean;
}): AgentTool[] {
  const tools: AgentTool[] = [
    {
      declaration: {
        name: "house_dashboard",
        description:
          "Show a live house dashboard: lights, litter box, Spotify, and outdoor weather, plus suggested follow-up actions. Call this when someone asks for the house status, dashboard, what's on, or a home overview.",
        parameters: { type: "object", properties: {} },
      },
      async run(_args, ctx) {
        const channel = ctx.channel ?? "board";
        const dash = await fetchHouseDashboard();
        return {
          response: {
            ...dash,
            summary: formatHouseDashboardText(dash, channel),
          },
          label: "House dashboard",
          quickActions: dash.quickActions,
        };
      },
    },
  ];

  if (ready.hue) {
    tools.push(
      {
        declaration: {
          name: "list_lights",
          description: "List Hue rooms/zones and whether their lights are on.",
          parameters: { type: "object", properties: {} },
        },
        async run() {
          try {
            const areas = await listHueAreas();
            return {
              response: { areas },
              label: `Listed ${areas.length} Hue room(s)`,
            };
          } catch (e) {
            throw new Error(formatHueError(e));
          }
        },
      },
      {
        declaration: {
          name: "control_lights",
          description:
            "Turn a Hue room/zone on or off, set its brightness as a percent (0-100; 0 turns it off), or set a theme (bright, relax, focus, nightlight). Match the room name from list_lights (e.g. Living room). For \"dim the living room to 40%\" pass brightness 40. If no level is given for \"dim\", ask which level. If the bridge is unreachable after a power outage, tell the family to tap Find bridge on the Hue widget (re-pair with the link button only if unauthorized).",
          parameters: {
            type: "object",
            properties: {
              area: {
                type: "string",
                description: 'Room or zone name, e.g. "Living room" or "Kitchen"',
              },
              on: {
                type: "boolean",
                description: "true = on, false = off (omit when setting a theme or brightness)",
              },
              brightness: {
                type: "number",
                description:
                  "Brightness percent 0-100 (mapped to Hue 1-254). 0 turns the room off; any higher value turns it on at that level. Can be combined with a theme to override the theme's level.",
              },
              theme: {
                type: "string",
                enum: ["bright", "relax", "focus", "nightlight"],
                description: "Optional mood; turns the room on",
              },
            },
            required: ["area"],
          },
        },
        async run(args) {
          try {
            const result = await controlHueArea({
              area: str(args.area) ?? "",
              on: bool(args.on),
              theme: str(args.theme),
              brightness: args.brightness,
            });
            const bri = result.brightness;
            const what = result.theme
              ? `${result.theme}${bri !== undefined ? ` ${bri}%` : ""} in ${result.area.name}`
              : bri !== undefined && bri > 0
                ? `${bri}% · ${result.area.name}`
                : `${result.on ? "On" : "Off"} · ${result.area.name}`;
            return {
              response: {
                area: result.area.name,
                on: result.on,
                theme: result.theme ?? null,
                brightnessPercent: result.brightness ?? null,
              },
              label: what,
            };
          } catch (e) {
            throw new Error(formatHueError(e));
          }
        },
      },
    );
  }

  if (ready.spotify) {
    tools.push({
      declaration: {
        name: "spotify_control",
        description:
          "Control Spotify on the family's active speaker. play resumes whatever was last playing and cannot choose content. To start specific content use play_album (query = album title, optional artist) for requests like \"play Abbey Road\", or play_mood (query = mood/genre/activity keywords, e.g. \"chill cooking\") for requests like \"play something chill for cooking\". Also pause, next, previous, set_volume (0–100).",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: [
                "play",
                "pause",
                "next",
                "previous",
                "set_volume",
                "play_album",
                "play_mood",
              ],
            },
            query: {
              type: "string",
              description:
                "For play_album: album title. For play_mood: short mood/genre/activity keywords for a playlist search, e.g. \"chill cooking\"",
            },
            artist: {
              type: "string",
              description: "For play_album only: artist name to disambiguate",
            },
            volumePercent: {
              type: "number",
              description: "For set_volume only, 0–100",
            },
          },
          required: ["action"],
        },
      },
      async run(args) {
        const action = str(args.action) ?? "";
        if (action === "play_album" || action === "play_mood") {
          const kind = action === "play_album" ? "album" : "playlist";
          const played = await playSpotifyContext(spotifyApiFetch, {
            kind,
            query: str(args.query) ?? "",
            artist: str(args.artist),
          });
          return {
            response: {
              ok: true,
              action,
              kind: played.kind,
              name: played.name,
              by: played.owner,
              device: played.device,
            },
            label: `Spotify · ${played.name}`,
          };
        }
        let endpoint = "";
        let method: "PUT" | "POST" = "PUT";
        switch (action) {
          case "play":
            endpoint = "/me/player/play";
            break;
          case "pause":
            endpoint = "/me/player/pause";
            break;
          case "next":
            endpoint = "/me/player/next";
            method = "POST";
            break;
          case "previous":
            endpoint = "/me/player/previous";
            method = "POST";
            break;
          case "set_volume": {
            const vol = Math.max(0, Math.min(100, Math.round(Number(args.volumePercent))));
            if (!Number.isFinite(vol)) throw new Error("volumePercent must be 0–100");
            endpoint = `/me/player/volume?volume_percent=${vol}`;
            break;
          }
          default:
            throw new Error("Unsupported Spotify action");
        }
        const res = await spotifyApiFetch(endpoint, { method });
        if (res.status >= 400) {
          const detail =
            res.data && typeof res.data === "object"
              ? JSON.stringify(res.data).slice(0, 120)
              : "";
          throw new Error(`Spotify ${res.status}${detail ? `: ${detail}` : ""}`);
        }
        const labels: Record<string, string> = {
          play: "Spotify · play",
          pause: "Spotify · pause",
          next: "Spotify · next",
          previous: "Spotify · previous",
          set_volume: `Spotify · volume ${Math.round(Number(args.volumePercent))}%`,
        };
        return { response: { ok: true, action }, label: labels[action] ?? `Spotify · ${action}` };
      },
    });
  }

  if (ready.catlink) {
    tools.push({
      declaration: {
        name: "catlink_control",
        description:
          "Control the CatLink litter box: clean_now, refill_litter, change_bag, or reset_bin.",
        parameters: {
          type: "object",
          properties: {
            action: {
              type: "string",
              enum: ["clean_now", "refill_litter", "change_bag", "reset_bin"],
            },
          },
          required: ["action"],
        },
      },
      async run(args) {
        const action = (str(args.action) ?? "") as CatlinkAction;
        if (!CATLINK_ACTIONS.has(action)) throw new Error("Unsupported CatLink action");
        await executeCatlinkAction(action);
        const labels: Record<CatlinkAction, string> = {
          clean_now: "CatLink · clean",
          refill_litter: "CatLink · refill litter",
          change_bag: "CatLink · change bag",
          reset_bin: "CatLink · reset bin",
        };
        return { response: { ok: true, action }, label: labels[action] };
      },
    });
  }

  if (ready.nest) {
    tools.push({
      declaration: {
        name: "nest_thermostat",
        description:
          "Read or change Nest thermostats. action=status lists each thermostat's mode, target, and current temperature (°F). action=set changes mode and/or target. Pass device as the room/thermostat name (e.g. downstairs) when more than one exists. For heat or cool use targetF; for heat_cool use heatF and coolF. Targets are limited to 50–90°F and refused while the thermostat is in Eco mode or off.",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["status", "set"] },
            device: {
              type: "string",
              description: 'Thermostat name from status, e.g. "Downstairs"',
            },
            mode: { type: "string", enum: ["heat", "cool", "heat_cool", "off"] },
            targetF: { type: "number", description: "Single target in °F for heat or cool mode" },
            heatF: { type: "number", description: "Low target in °F for heat_cool mode" },
            coolF: { type: "number", description: "High target in °F for heat_cool mode" },
          },
          required: ["action"],
        },
      },
      async run(args) {
        const action = str(args.action) ?? "";
        const projectId = getNestProjectId();
        if (!projectId) throw new Error("Set GOOGLE_NEST_PROJECT_ID");
        try {
          const token = await getNestAccessToken(getBackgroundGoogleRedirectUri());
          if (action === "status") {
            const { deviceList } = await fetchNestSdmState(token, projectId);
            const thermostats = listThermostats(deviceList);
            return {
              response: { thermostats },
              label: `Nest · ${thermostats.length} thermostat(s)`,
            };
          }
          if (action !== "set") throw new Error("Unsupported Nest action");
          const result = await changeNestThermostat(token, projectId, str(args.device), {
            mode: args.mode,
            targetF: args.targetF,
            heatF: args.heatF,
            coolF: args.coolF,
          });
          if (!result.unchanged) {
            void noteManualNestHeatOverride().catch(() => {});
          }
          const t = applyPlanToState(result.thermostat, result.plan);
          const what =
            t.mode === "HEATCOOL"
              ? `${modeLabel(t.mode)} ${t.heatF}–${t.coolF}°F`
              : t.mode && t.mode !== "OFF" && t.targetF !== null
                ? `${modeLabel(t.mode)} ${t.targetF}°F`
                : t.mode
                  ? modeLabel(t.mode)
                  : "updated";
          return {
            response: { ok: true, unchanged: result.unchanged, thermostat: t },
            label: `Nest · ${t.label} · ${what}`,
          };
        } catch (e) {
          if (e instanceof ThermostatError) throw new Error(e.message);
          throw e;
        }
      },
    });

    tools.push({
      declaration: {
        name: "nest_presence_heat",
        description:
          "Read or change Nest presence-heat rules (Who’s Home → daytime HEAT buckets + Pacific night home/empty temps). action=status returns the live rules and current desired target. action=set updates enabled, quietPeriodMinutes, overridePauseMinutes, softMinF/softMaxF, nightEnabled, night window hours/minutes, nightHomeTargetF, nightEmptyTargetF, and/or daytime rules (nobody_home, just_hugo, just_caroline, both_parents, at_least_one_kid). Soft band clamps temps. Rule changes do not write Nest immediately — quiet period still applies. Prefer this over inventing Settings UI when the family clips rules into chat or asks e.g. \"make night empty 58\".",
        parameters: {
          type: "object",
          properties: {
            action: { type: "string", enum: ["status", "set"] },
            enabled: { type: "boolean" },
            quietPeriodMinutes: { type: "number" },
            overridePauseMinutes: { type: "number" },
            softMinF: { type: "number" },
            softMaxF: { type: "number" },
            nightEnabled: { type: "boolean" },
            nightStartHour: { type: "number" },
            nightStartMinute: { type: "number" },
            nightEndHour: { type: "number" },
            nightEndMinute: { type: "number" },
            nightHomeTargetF: {
              type: "number",
              description: "Night setpoint °F when anyone is home",
            },
            nightEmptyTargetF: {
              type: "number",
              description: "Night setpoint °F when the house is empty",
            },
            nobody_home: { type: "number", description: "Daytime °F when nobody is home" },
            just_hugo: { type: "number", description: "Daytime °F when only Hugo is home" },
            just_caroline: {
              type: "number",
              description: "Daytime °F when only Caroline is home",
            },
            both_parents: {
              type: "number",
              description: "Daytime °F when both parents are home (no kids)",
            },
            at_least_one_kid: {
              type: "number",
              description: "Daytime °F when at least one kid is home",
            },
            clearOverride: {
              type: "boolean",
              description: "Clear the 60-minute manual pause early",
            },
            pause: {
              type: "boolean",
              description: "Start a manual override pause now",
            },
          },
          required: ["action"],
        },
      },
      async run(args) {
        const action = str(args.action) ?? "";
        if (action === "status") {
          const status = await getPresenceHeatStatus();
          return {
            response: status,
            label: status.enabled
              ? `Presence heat · on · ${status.desiredTargetF}°F`
              : "Presence heat · off",
          };
        }
        if (action !== "set") throw new Error("Unsupported presence-heat action");

        const rules: Partial<Record<OccupancyBucket, number>> = {};
        for (const bucket of OCCUPANCY_BUCKETS) {
          const n =
            typeof args[bucket] === "number"
              ? (args[bucket] as number)
              : Number(args[bucket]);
          if (Number.isFinite(n)) rules[bucket] = n;
        }

        const num = (v: unknown): number | undefined => {
          if (v === undefined || v === null || v === "") return undefined;
          const n = typeof v === "number" ? v : Number(v);
          return Number.isFinite(n) ? n : undefined;
        };

        const status = await patchPresenceHeatConfig({
          enabled: bool(args.enabled),
          quietPeriodMinutes: num(args.quietPeriodMinutes),
          overridePauseMinutes: num(args.overridePauseMinutes),
          softMinF: num(args.softMinF),
          softMaxF: num(args.softMaxF),
          nightEnabled: bool(args.nightEnabled),
          nightStartHour: num(args.nightStartHour),
          nightStartMinute: num(args.nightStartMinute),
          nightEndHour: num(args.nightEndHour),
          nightEndMinute: num(args.nightEndMinute),
          nightHomeTargetF: num(args.nightHomeTargetF),
          nightEmptyTargetF: num(args.nightEmptyTargetF),
          rules: Object.keys(rules).length ? rules : undefined,
          pause: args.pause === true || args.pause === "true",
          clearOverride: args.clearOverride === true || args.clearOverride === "true",
        });

        const bits: string[] = [];
        if (bool(args.enabled) !== undefined) bits.push(status.enabled ? "on" : "off");
        if (num(args.nightEmptyTargetF) !== undefined) {
          bits.push(`night empty ${status.nightEmptyTargetF}°`);
        }
        if (num(args.nightHomeTargetF) !== undefined) {
          bits.push(`night home ${status.nightHomeTargetF}°`);
        }
        for (const bucket of OCCUPANCY_BUCKETS) {
          if (rules[bucket] !== undefined) {
            bits.push(`${bucket} ${status.rules[bucket].targetF}°`);
          }
        }
        return {
          response: { ok: true, ...status },
          label: bits.length
            ? `Presence heat · ${bits.join(" · ")}`
            : "Presence heat · updated",
        };
      },
    });
  }

  return tools;
}
