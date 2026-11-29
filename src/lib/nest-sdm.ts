import { getGoogleAccessToken } from "@/lib/google";
import {
  ThermostatError,
  listThermostats,
  mapSdmCommandError,
  planThermostatChange,
  resolveThermostat,
  type ThermostatChangeRequest,
  type ThermostatPlan,
  type ThermostatState,
} from "@/lib/nest-thermostat";

export const NEST_API_VERSION = 4;
const SDM_SCOPE = "https://www.googleapis.com/auth/sdm.service";

export type NestDevice = {
  name?: string;
  type?: string;
  parentRelations?: Array<{ parent?: string; displayName?: string }>;
  traits?: {
    "sdm.devices.traits.Info"?: { customName?: string };
    "sdm.devices.traits.Temperature"?: { ambientTemperatureCelsius?: number };
    "sdm.devices.traits.Humidity"?: { ambientHumidityPercent?: number };
  };
};

type NestDevicesResponse = {
  devices?: NestDevice[];
};

type NestStructuresResponse = {
  structures?: Array<{ name?: string }>;
};

type SdmErrorBody = { error?: { message?: string; status?: string } };

export type SdmFetchResult<T> = {
  ok: boolean;
  status: number;
  data: (T & SdmErrorBody) | null;
};

export function cToF(c: number): number {
  return c * (9 / 5) + 32;
}

/** Google Nest Partner Connections Manager — grants home/device access for SDM. */
export function buildNestPartnerConnectionsAuthUrl(
  enterpriseId: string,
  clientId: string,
  redirectUri: string,
): string {
  const params = new URLSearchParams({
    redirect_uri: redirectUri,
    access_type: "offline",
    prompt: "consent",
    client_id: clientId,
    response_type: "code",
    scope: SDM_SCOPE,
  });
  return `https://nestservices.google.com/partnerconnections/${encodeURIComponent(enterpriseId)}/auth?${params.toString()}`;
}

export function mapGoogleOAuthError(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  if (msg.includes("invalid_grant")) {
    return "Google refresh token rejected. Disconnect Google and link again.";
  }
  if (msg.includes("not linked")) {
    return "Google account not linked";
  }
  return msg || "google_oauth_error";
}

async function fetchSdmJson<T>(url: string, accessToken: string): Promise<SdmFetchResult<T>> {
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  const text = await res.text().catch(() => "");
  if (!text) return { ok: res.ok, status: res.status, data: null };
  try {
    return { ok: res.ok, status: res.status, data: JSON.parse(text) as T & SdmErrorBody };
  } catch {
    return { ok: res.ok, status: res.status, data: null };
  }
}

export function pickClimateDevice(list: NestDevice[]): NestDevice | null {
  const withClimate = list.filter((d) => {
    const c = d.traits?.["sdm.devices.traits.Temperature"]?.ambientTemperatureCelsius;
    const h = d.traits?.["sdm.devices.traits.Humidity"]?.ambientHumidityPercent;
    return Number.isFinite(c) || Number.isFinite(h);
  });
  return withClimate[0] ?? null;
}

function sdmEnterpriseBase(enterpriseId: string): string {
  return `https://smartdevicemanagement.googleapis.com/v1/enterprises/${encodeURIComponent(enterpriseId)}`;
}

export async function fetchNestSdmState(
  accessToken: string,
  enterpriseId: string,
): Promise<{
  structures: SdmFetchResult<NestStructuresResponse>;
  devices: SdmFetchResult<NestDevicesResponse>;
  deviceList: NestDevice[];
}> {
  const structuresUrl = `${sdmEnterpriseBase(enterpriseId)}/structures`;
  const devicesUrl = `${sdmEnterpriseBase(enterpriseId)}/devices`;
  const structures = await fetchSdmJson<NestStructuresResponse>(structuresUrl, accessToken);
  const devicesResult = await fetchSdmJson<NestDevicesResponse>(devicesUrl, accessToken);
  return {
    structures,
    devices: devicesResult,
    deviceList: devicesResult.data?.devices ?? [],
  };
}

export async function executeNestCommand(
  accessToken: string,
  deviceName: string,
  command: string,
  params: Record<string, unknown>,
): Promise<void> {
  if (!/^enterprises\/[^/]+\/devices\/[^/]+$/.test(deviceName)) {
    throw new ThermostatError("device_not_found", "Invalid thermostat id.", 404);
  }
  const res = await fetch(
    `https://smartdevicemanagement.googleapis.com/v1/${deviceName}:executeCommand`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify({ command, params }),
      cache: "no-store",
    },
  );
  if (res.ok) return;
  const body = (await res.json().catch(() => null)) as SdmErrorBody | null;
  throw mapSdmCommandError(res.status, body?.error?.message);
}

export type NestThermostatChangeResult = {
  thermostat: ThermostatState;
  plan: ThermostatPlan;
  /** True when nothing needed sending (already in the requested mode, no setpoint). */
  unchanged: boolean;
};

/** Read thermostats, validate the request against the chosen device, then send SDM commands. */
export async function changeNestThermostat(
  accessToken: string,
  enterpriseId: string,
  selector: string | null | undefined,
  req: ThermostatChangeRequest,
): Promise<NestThermostatChangeResult> {
  const state = await fetchNestSdmState(accessToken, enterpriseId);
  if (state.devices.status === 401) throw mapSdmCommandError(401, null);
  if (state.devices.status === 403) throw mapSdmCommandError(403, state.devices.data?.error?.message);
  if (!state.devices.ok) {
    throw new ThermostatError(
      "upstream_error",
      `Failed to read Nest devices${state.devices.data?.error?.message ? `: ${state.devices.data.error.message}` : ""}`,
      502,
    );
  }
  const thermostat = resolveThermostat(listThermostats(state.deviceList), selector);
  const plan = planThermostatChange(thermostat, req);
  for (const c of plan.commands) {
    await executeNestCommand(accessToken, thermostat.name, c.command, c.params);
  }
  return { thermostat, plan, unchanged: plan.commands.length === 0 };
}

export { getGoogleAccessToken as getNestAccessToken };
