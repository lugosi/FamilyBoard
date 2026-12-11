import fs from "fs/promises";
import path from "path";
import { getDataDir } from "./data-dir";
import { encryptCatlinkPassword, signCatlinkParameters } from "./catlink-crypto";

const SESSION_FILE = "catlink-session.json";
const RETURN_CODE_TOKEN_EXPIRED = 1002;
const RETURN_CODE_WRONG_PASSWORD = 2002;
const PASSWORD_MAX_LENGTH = 16;

const API_USA = "https://app-usa.catlinks.cn/api/";

/** CatLink cloud regions (same set as hasscc/catlink). */
const CATLINK_API_REGIONS = [
  API_USA,
  "https://app.catlinks.cn/api/",
  "https://app-sh.catlinks.cn/api/",
  "https://app-sgp.catlinks.cn/api/",
] as const;

export type CatlinkAction =
  | "clean_now"
  | "refill_litter"
  | "change_bag"
  | "reset_bin";

export type CatlinkSnapshot = {
  deviceId: string;
  deviceName: string;
  model?: string;
  deviceType?: string;
  online?: boolean;
  catName?: string;
  catWeightKg?: number;
  peeCountToday?: number;
  poopCountToday?: number;
  wasteBinFull?: boolean;
  wasteBinStatusLabel?: string;
  updatedAt?: string;
};

type CatlinkConfig = {
  phone: string;
  phoneIac: string;
  password?: string;
  apiBase: string;
  deviceId?: string;
  language: string;
};

type CatlinkSession = {
  token?: string;
  phone?: string;
  phoneIac?: string;
  apiBase?: string;
  updatedAt?: string;
};

export type CatlinkLinkInput = {
  phone: string;
  phoneIac?: string;
  password: string;
};

type CatlinkDeviceListItem = {
  id?: string;
  mac?: string;
  model?: string;
  deviceType?: string;
  deviceName?: string;
  currentErrorMessage?: string;
};

type DeviceApiKind = "scooper" | "litterbox" | "c08";

type DeviceInfo = Record<string, unknown>;

type CatListItem = {
  id?: string;
  petName?: string;
  deviceName?: string;
  name?: string;
  weight?: number | string;
};

function normalizeApiBase(raw: string): string {
  return raw.endsWith("/") ? raw : `${raw}/`;
}

/** Split a phone field into CatLink internationalCode + national mobile number. */
function parsePhoneInput(
  raw: string,
  defaultIac = "1",
): { phoneIac: string; mobile: string } {
  const trimmed = raw.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (!digits) {
    return { phoneIac: defaultIac, mobile: "" };
  }

  if (trimmed.startsWith("+")) {
    if (digits.startsWith("1") && digits.length === 11) {
      return { phoneIac: "1", mobile: digits.slice(1) };
    }
    if (digits.startsWith("86") && digits.length >= 11) {
      return { phoneIac: "86", mobile: digits.slice(2) };
    }
    for (const len of [3, 2, 1]) {
      if (digits.length > len + 6) {
        return { phoneIac: digits.slice(0, len), mobile: digits.slice(len) };
      }
    }
  }

  // US/Canada: 11 digits starting with 1 when country code omitted
  if (digits.length === 11 && digits.startsWith("1")) {
    return { phoneIac: "1", mobile: digits.slice(1) };
  }

  return { phoneIac: defaultIac, mobile: digits };
}

function buildBaseConfig(
  phone: string,
  phoneIac: string,
  apiBase?: string,
): Omit<CatlinkConfig, "password"> {
  const apiBaseRaw =
    apiBase?.trim() || process.env.CATLINK_API_BASE?.trim() || API_USA;
  return {
    phone,
    phoneIac,
    apiBase: normalizeApiBase(apiBaseRaw),
    deviceId: process.env.CATLINK_DEVICE_ID?.trim() || undefined,
    language: process.env.CATLINK_LANGUAGE?.trim() || "en_US",
  };
}

function loginApiBases(): string[] {
  const envBase = process.env.CATLINK_API_BASE?.trim();
  const normalizedEnv = envBase ? normalizeApiBase(envBase) : null;
  const bases = normalizedEnv ? [normalizedEnv] : [];
  for (const base of CATLINK_API_REGIONS) {
    if (!bases.includes(base)) bases.push(base);
  }
  return bases;
}

const LOGIN_API_PATHS = ["login/password", "login/password/v2"] as const;

function loginErrorMessage(rsp: Record<string, unknown>): string {
  const msg = typeof rsp.msg === "string" ? rsp.msg : "Login failed";
  const code = typeof rsp.returnCode === "number" ? rsp.returnCode : undefined;

  if (code === RETURN_CODE_WRONG_PASSWORD) {
    return [
      "CatLink recognized your phone number but rejected the password.",
      "In the CatLink app: log out, choose phone + password login (not SMS), and confirm the password works there first.",
      "Then set a new short password (8–12 letters/numbers) under Account → Security, log out again, and link here.",
      "Only one session is allowed — stay logged out of the app while linking.",
    ].join(" ");
  }
  if (code === 1001 && msg.toLowerCase().includes("null input")) {
    return "CatLink rejected the login request. Try a shorter password (8–16 characters) and link again.";
  }

  return code != null ? `${msg} (code ${code})` : msg;
}

type LoginAttempt =
  | { ok: true; token: string; apiBase: string }
  | { ok: false; returnCode?: number; msg: string };

async function attemptPasswordLogin(
  apiBase: string,
  phoneIac: string,
  mobile: string,
  plainPassword: string,
): Promise<LoginAttempt> {
  const cfg = buildBaseConfig(mobile, phoneIac, apiBase);
  const trimmed = plainPassword.trim();
  const password =
    trimmed.length <= PASSWORD_MAX_LENGTH
      ? encryptCatlinkPassword(trimmed)
      : trimmed;

  let sawWrongPassword = false;
  let lastMsg = "Login failed";

  for (const loginPath of LOGIN_API_PATHS) {
    let rsp: Record<string, unknown>;
    try {
      rsp = await catlinkRequest(cfg, undefined, loginPath, "POST", {
        platform: "ANDROID",
        internationalCode: phoneIac,
        mobile,
        password,
      });
    } catch (e) {
      const message = e instanceof Error ? e.message : "CatLink request failed";
      return { ok: false, msg: message };
    }

    const token = (rsp.data as { token?: string } | undefined)?.token;
    if (token) {
      return { ok: true, token, apiBase: cfg.apiBase };
    }

    const returnCode =
      typeof rsp.returnCode === "number" ? rsp.returnCode : undefined;
    lastMsg = loginErrorMessage(rsp);
    if (returnCode === RETURN_CODE_WRONG_PASSWORD) {
      sawWrongPassword = true;
      continue;
    }
  }

  return {
    ok: false,
    returnCode: sawWrongPassword ? RETURN_CODE_WRONG_PASSWORD : undefined,
    msg: lastMsg,
  };
}

export async function isCatlinkLinked(): Promise<boolean> {
  const session = await readSession();
  return Boolean(session?.token);
}

export async function getCatlinkConfig(): Promise<CatlinkConfig | null> {
  const session = await readSession();
  const envPhoneRaw = process.env.CATLINK_PHONE?.trim();
  const envPassword = process.env.CATLINK_PASSWORD?.trim();
  const defaultIac =
    session?.phoneIac?.trim() ||
    process.env.CATLINK_PHONE_IAC?.trim() ||
    "1";

  let phone: string;
  let phoneIac: string;

  if (session?.phone) {
    phone = session.phone;
    phoneIac = defaultIac;
  } else if (envPhoneRaw) {
    const parsed = parsePhoneInput(envPhoneRaw, defaultIac);
    phone = parsed.mobile;
    phoneIac = parsed.phoneIac;
  } else {
    return null;
  }

  if (!phone) return null;

  if (!session?.token && !envPassword) return null;

  return {
    ...buildBaseConfig(phone, phoneIac, session?.apiBase),
    password: envPassword || undefined,
  };
}

export function getCatlinkEnvReady(): boolean {
  const phoneRaw = process.env.CATLINK_PHONE?.trim();
  const password = process.env.CATLINK_PASSWORD?.trim();
  return Boolean(phoneRaw && password);
}

async function readSession(): Promise<CatlinkSession | null> {
  const file = path.join(getDataDir(), SESSION_FILE);
  try {
    const raw = await fs.readFile(file, "utf-8");
    return JSON.parse(raw) as CatlinkSession;
  } catch {
    return null;
  }
}

async function writeSession(session: CatlinkSession): Promise<void> {
  const file = path.join(getDataDir(), SESSION_FILE);
  await fs.writeFile(file, JSON.stringify(session, null, 2), "utf-8");
}

async function clearSession(): Promise<void> {
  const file = path.join(getDataDir(), SESSION_FILE);
  try {
    await fs.unlink(file);
  } catch {
    /* noop */
  }
}

function apiUrl(cfg: CatlinkConfig, apiPath: string): string {
  return `${cfg.apiBase}${apiPath.replace(/^\//, "")}`;
}

function prepareParams(
  params: Record<string, string | number | boolean>,
  token?: string,
): Record<string, string> {
  const prepared: Record<string, string> = {};
  for (const [key, value] of Object.entries(params)) {
    prepared[key] = String(value);
  }
  prepared.noncestr = String(Date.now());
  if (token) prepared.token = token;
  prepared.sign = signCatlinkParameters(prepared);
  return prepared;
}

async function catlinkRequest(
  cfg: CatlinkConfig,
  token: string | undefined,
  apiPath: string,
  method: "GET" | "POST",
  params: Record<string, string | number | boolean> = {},
): Promise<Record<string, unknown>> {
  const prepared = prepareParams(params, token);
  const headers: Record<string, string> = {
    language: cfg.language,
    "User-Agent": "CATLINK/4.1.5 (iPhone; iOS 26.2.1; Scale/3.00)",
    app_version: "4.1.5",
    system_version: "26.2.1",
    token: token ?? "",
  };

  let response: Response;
  if (method === "GET") {
    const url = new URL(apiUrl(cfg, apiPath));
    for (const [key, value] of Object.entries(prepared)) {
      url.searchParams.set(key, value);
    }
    response = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } else {
    const body = new URLSearchParams();
    for (const [key, value] of Object.entries(prepared)) {
      body.set(key, value);
    }
    response = await fetch(apiUrl(cfg, apiPath), {
      method: "POST",
      headers: {
        ...headers,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  }

  let data: Record<string, unknown>;
  try {
    data = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new Error(`Catlink API returned non-JSON for ${apiPath}`);
  }
  return data;
}

async function loginWithPassword(cfg: CatlinkConfig, plainPassword: string): Promise<string> {
  const result = await attemptPasswordLogin(
    cfg.apiBase,
    cfg.phoneIac,
    cfg.phone,
    plainPassword,
  );
  if (!result.ok) {
    throw new Error(result.msg);
  }

  await writeSession({
    token: result.token,
    phone: cfg.phone,
    phoneIac: cfg.phoneIac,
    apiBase: result.apiBase,
    updatedAt: new Date().toISOString(),
  });
  return result.token;
}

async function getToken(cfg: CatlinkConfig): Promise<string> {
  const session = await readSession();
  if (session?.token) return session.token;
  if (!cfg.password) {
    throw new Error("Catlink session expired. Link Catlink again from the board.");
  }
  return loginWithPassword(cfg, cfg.password);
}

async function requestWithAuth(
  cfg: CatlinkConfig,
  apiPath: string,
  method: "GET" | "POST",
  params: Record<string, string | number | boolean> = {},
): Promise<Record<string, unknown>> {
  let token = await getToken(cfg);
  let rsp = await catlinkRequest(cfg, token, apiPath, method, params);
  if (rsp.returnCode === RETURN_CODE_TOKEN_EXPIRED) {
    if (!cfg.password) {
      await clearSession();
      throw new Error("Catlink session expired. Link Catlink again from the board.");
    }
    token = await loginWithPassword(cfg, cfg.password);
    rsp = await catlinkRequest(cfg, token, apiPath, method, params);
  }
  return rsp;
}

export async function linkCatlinkAccount(input: CatlinkLinkInput): Promise<void> {
  const defaultIac =
    input.phoneIac?.trim() ||
    process.env.CATLINK_PHONE_IAC?.trim() ||
    "1";
  const { phoneIac, mobile } = parsePhoneInput(input.phone, defaultIac);
  if (!mobile) {
    throw new Error("Phone number is required");
  }
  const password = input.password.trim();
  if (!password) {
    throw new Error("Password is required");
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    throw new Error(`Catlink passwords must be ${PASSWORD_MAX_LENGTH} characters or fewer`);
  }

  let lastError = "Login failed on all CatLink regions";

  for (const apiBase of loginApiBases()) {
    const result = await attemptPasswordLogin(
      apiBase,
      phoneIac,
      mobile,
      password,
    );
    if (result.ok) {
      await writeSession({
        token: result.token,
        phone: mobile,
        phoneIac,
        apiBase: result.apiBase,
        updatedAt: new Date().toISOString(),
      });
      return;
    }

    if (result.returnCode === RETURN_CODE_WRONG_PASSWORD) {
      throw new Error(result.msg);
    }
    lastError = result.msg;
  }

  throw new Error(
    `${lastError}. Check your phone number (e.g. 4244420566 or +1 424 442 0566) and CatLink app password.`,
  );
}

export async function unlinkCatlinkAccount(): Promise<void> {
  await clearSession();
}

function assertSuccess(rsp: Record<string, unknown>, action: string): void {
  const code = typeof rsp.returnCode === "number" ? rsp.returnCode : 0;
  if (code !== 0) {
    const msg = typeof rsp.msg === "string" ? rsp.msg : `${action} failed`;
    throw new Error(msg);
  }
}

function classifyDevice(device: CatlinkDeviceListItem): DeviceApiKind {
  const type = (device.deviceType ?? "").toUpperCase();
  const model = (device.model ?? "").toUpperCase();
  if (type === "C08") return "c08";
  if (
    type === "LITTER_BOX_599" ||
    type.includes("LITTER") ||
    model.includes("SE") ||
    model.includes("BAYMAX") ||
    model.includes("599")
  ) {
    return "litterbox";
  }
  return "scooper";
}

function getBoardTimezone(): string {
  return process.env.DEFAULT_TIMEZONE?.trim() || "America/Los_Angeles";
}

function todayDateLocal(timezoneId?: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timezoneId || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function catDisplayName(cat: CatListItem): string | undefined {
  for (const key of ["petName", "deviceName", "name"] as const) {
    const value = cat[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function pickCat(cats: CatListItem[]): CatListItem | undefined {
  return cats.find((cat) => cat.id) ?? cats[0];
}

async function listCats(cfg: CatlinkConfig): Promise<CatListItem[]> {
  const timezoneId = getBoardTimezone();
  const rsp = await requestWithAuth(cfg, "token/pet/health/v3/cats", "GET", {
    timezoneId,
  });
  if (rsp.returnCode !== 0) return [];
  const data = rsp.data as { cats?: CatListItem[] } | undefined;
  return data?.cats ?? [];
}

async function fetchCatSummary(
  cfg: CatlinkConfig,
  petId: string,
  dateKey?: string,
): Promise<Record<string, unknown>> {
  const timezoneId = getBoardTimezone();
  const rsp = await requestWithAuth(cfg, "token/pet/health/v3/summarySimple", "GET", {
    petId,
    date: dateKey || todayDateLocal(timezoneId),
    sport: 1,
    timezoneId,
  });
  if (rsp.returnCode !== 0) return {};
  return (rsp.data as Record<string, unknown>) ?? {};
}

function shiftLocalDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "UTC",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(dt);
}

/**
 * Backfill recent CatLink weight/toilet days via summarySimple(date=…).
 * One request per day; skips days that already have weight. Does not touch today.
 */
export async function backfillCatlinkDietHistory(options?: {
  days?: number;
}): Promise<number> {
  const cfg = await getCatlinkConfig();
  if (!cfg) return 0;
  const daysBack = Math.max(1, Math.min(options?.days ?? 90, 180));
  const { upsertCatDietDay, listCatDietHistory, localDateKey, CAT_DIET_HISTORY_DAYS } =
    await import("./cat-diet-history");
  const existing = new Map(
    (await listCatDietHistory(CAT_DIET_HISTORY_DAYS)).map(
      (d) => [d.dateKey, d] as const,
    ),
  );
  const timezoneId = getBoardTimezone();
  const today = localDateKey(new Date(), timezoneId);
  const cats = await listCats(cfg);
  const cat = pickCat(cats);
  if (!cat?.id) return 0;

  let wrote = 0;
  for (let i = 1; i <= daysBack; i++) {
    const dateKey = shiftLocalDateKey(today, -i);
    const row = existing.get(dateKey);
    if (row?.catWeightKg != null) continue;
    try {
      const summary = await fetchCatSummary(cfg, String(cat.id), dateKey);
      const stats = parseCatStats(cat, summary);
      if (
        stats.catWeightKg == null &&
        stats.peeCountToday == null &&
        stats.poopCountToday == null
      ) {
        continue;
      }
      await upsertCatDietDay({
        dateKey,
        catName: stats.catName,
        catWeightKg: stats.catWeightKg,
        peeCount: stats.peeCountToday,
        poopCount: stats.poopCountToday,
      });
      wrote += 1;
    } catch {
      /* skip day */
    }
  }
  return wrote;
}

function parseCatStats(
  cat: CatListItem,
  summary: Record<string, unknown>,
): Pick<CatlinkSnapshot, "catName" | "catWeightKg" | "peeCountToday" | "poopCountToday"> {
  const toilet = (summary.toilet as Record<string, unknown>) ?? {};
  const pee = toNumber(toilet.peed);
  const poop = toNumber(toilet.pood);
  const profileWeight = toNumber(cat.weight);
  const visitWeight = toNumber(toilet.weightAvg);
  const weight = profileWeight ?? visitWeight;

  return {
    catName: catDisplayName(cat),
    catWeightKg: weight ?? undefined,
    peeCountToday: pee !== null ? Math.round(pee) : undefined,
    poopCountToday: poop !== null ? Math.round(poop) : undefined,
  };
}

function infoApiPath(kind: DeviceApiKind): string {
  if (kind === "c08") return "token/litterbox/info/c08";
  if (kind === "litterbox") return "token/litterbox/info";
  return "token/device/info";
}

async function listDevices(cfg: CatlinkConfig): Promise<CatlinkDeviceListItem[]> {
  const rsp = await requestWithAuth(cfg, "token/device/union/list/sorted", "GET", {
    type: "NONE",
  });
  assertSuccess(rsp, "List devices");
  const data = rsp.data as { devices?: CatlinkDeviceListItem[] } | undefined;
  return data?.devices ?? [];
}

function pickDevice(
  devices: CatlinkDeviceListItem[],
  cfg: CatlinkConfig,
): CatlinkDeviceListItem {
  const litterDevices = devices.filter((d) => {
    const type = (d.deviceType ?? "").toUpperCase();
    const model = (d.model ?? "").toUpperCase();
    return (
      type.includes("SCOOPER") ||
      type.includes("LITTER") ||
      type === "C08" ||
      model.includes("SCOOPER") ||
      model.includes("LITTER")
    );
  });
  const pool = litterDevices.length > 0 ? litterDevices : devices;

  if (cfg.deviceId) {
    const match = pool.find((d) => d.id === cfg.deviceId);
    if (match) return match;
  }

  const seMatch = pool.find((d) => (d.model ?? "").toUpperCase().includes("SE"));
  if (seMatch) return seMatch;

  if (pool.length === 0) {
    throw new Error("No Catlink devices found on this account");
  }
  return pool[0];
}

async function fetchDeviceInfo(
  cfg: CatlinkConfig,
  device: CatlinkDeviceListItem,
): Promise<{ detail: DeviceInfo; kind: DeviceApiKind }> {
  if (!device.id) {
    throw new Error("Selected Catlink device has no id");
  }

  const kinds: DeviceApiKind[] = [];
  const primary = classifyDevice(device);
  kinds.push(primary);
  for (const kind of ["litterbox", "scooper", "c08"] as const) {
    if (!kinds.includes(kind)) kinds.push(kind);
  }

  for (const kind of kinds) {
    const rsp = await requestWithAuth(cfg, infoApiPath(kind), "GET", {
      deviceId: device.id,
    });
    if (rsp.returnCode !== 0) continue;
    const data = rsp.data as { deviceInfo?: DeviceInfo } | undefined;
    const detail = data?.deviceInfo ?? {};
    if (Object.keys(detail).length > 0) {
      return { detail, kind };
    }
  }

  throw new Error("Could not fetch Catlink device info");
}

async function resolveDevice(
  cfg: CatlinkConfig,
): Promise<{
  device: CatlinkDeviceListItem;
  kind: DeviceApiKind;
  detail: DeviceInfo;
}> {
  const devices = await listDevices(cfg);
  const device = pickDevice(devices, cfg);
  const { detail, kind } = await fetchDeviceInfo(cfg, device);
  return { device, kind, detail };
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const n = Number(value);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function toBool(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (value === "01" || value === "1" || value === 1 || value === true) return true;
  if (value === "00" || value === "0" || value === 0 || value === false) return false;
  if (value === "LOCKED") return true;
  if (value === "UNLOCKED") return false;
  if (value === "ALWAYS_OPEN") return true;
  if (value === "CLOSED") return false;
  return undefined;
}

function parseWasteBinStatus(detail: DeviceInfo): {
  wasteBinFull?: boolean;
  wasteBinStatusLabel?: string;
} {
  const errors = detail.deviceErrorList;
  if (Array.isArray(errors)) {
    for (const entry of errors) {
      const errkey =
        typeof entry === "object" && entry && "errkey" in entry
          ? String((entry as { errkey?: string }).errkey ?? "")
          : "";
      if (errkey.includes("garbage_tobe_full")) {
        return { wasteBinFull: true, wasteBinStatusLabel: "Change bag" };
      }
    }
  }

  const garbageStatus =
    typeof detail.garbageStatus === "string" ? detail.garbageStatus : "";
  if (garbageStatus === "02") {
    return { wasteBinFull: false, wasteBinStatusLabel: "Bag moving" };
  }
  if (garbageStatus === "03") {
    return { wasteBinFull: false, wasteBinStatusLabel: "Bag moving" };
  }

  const message = [
    detail.currentMessage,
    detail.currentError,
    detail.currentErrorMessage,
  ]
    .filter((v) => typeof v === "string" && v.trim())
    .join(" ");
  if (/waste|trash|garbage|full|已满|集便仓/i.test(message)) {
    return { wasteBinFull: true, wasteBinStatusLabel: "Change bag" };
  }

  return { wasteBinFull: false, wasteBinStatusLabel: "OK" };
}

export async function fetchCatlinkSnapshot(): Promise<CatlinkSnapshot> {
  const cfg = await getCatlinkConfig();
  if (!cfg) {
    throw new Error("catlink_not_configured");
  }

  const { device, detail } = await resolveDevice(cfg);
  const cats = await listCats(cfg);
  const cat = pickCat(cats);
  const catStats =
    cat?.id != null ? parseCatStats(cat, await fetchCatSummary(cfg, cat.id)) : {};
  const wasteBin = parseWasteBinStatus(detail);

  const snapshot: CatlinkSnapshot = {
    deviceId: device.id ?? "",
    deviceName: device.deviceName ?? "Catlink",
    model: typeof device.model === "string" ? device.model : undefined,
    deviceType: typeof device.deviceType === "string" ? device.deviceType : undefined,
    online: toBool(detail.online),
    ...catStats,
    ...wasteBin,
    updatedAt: new Date().toISOString(),
  };

  try {
    const { recordCatlinkDietSample } = await import("./cat-diet-history");
    await recordCatlinkDietSample(snapshot);
  } catch {
    /* history is best-effort */
  }

  return snapshot;
}

async function runCleanNow(
  cfg: CatlinkConfig,
  deviceId: string,
  kind: DeviceApiKind,
): Promise<void> {
  if (kind === "c08") {
    const rsp = await requestWithAuth(cfg, "token/litterbox/actionCmd/v3", "POST", {
      deviceId,
      action: "RUN",
      behavior: "CLEAN",
    });
    assertSuccess(rsp, "Clean now");
    return;
  }
  if (kind === "litterbox") {
    const rsp = await requestWithAuth(cfg, "token/litterbox/actionCmd", "POST", {
      deviceId,
      cmd: "01",
    });
    assertSuccess(rsp, "Clean now");
    return;
  }
  const rsp = await requestWithAuth(cfg, "token/device/actionCmd", "POST", {
    deviceId,
    cmd: "01",
  });
  assertSuccess(rsp, "Clean now");
}

async function runRefillLitter(
  cfg: CatlinkConfig,
  deviceId: string,
  kind: DeviceApiKind,
): Promise<void> {
  // Scooper SE / litterbox and C08: Add/Empty (level litter) is PAVE via actionCmd/v3.
  // Litterbox actionCmd only documents Cleaning (01) and Pause (00) — cmd "02" is invalid there.
  if (kind === "c08" || kind === "litterbox") {
    const rsp = await requestWithAuth(cfg, "token/litterbox/actionCmd/v3", "POST", {
      deviceId,
      action: "RUN",
      behavior: "PAVE",
    });
    assertSuccess(rsp, "Refill litter");
    return;
  }
  const rsp = await requestWithAuth(cfg, "token/device/actionCmd", "POST", {
    deviceId,
    cmd: "02",
  });
  assertSuccess(rsp, "Refill litter");
}

async function runChangeBag(
  cfg: CatlinkConfig,
  deviceId: string,
  kind: DeviceApiKind,
): Promise<void> {
  if (kind === "scooper") {
    throw new Error("Change bag is not supported on this Catlink model");
  }
  const rsp = await requestWithAuth(cfg, "token/litterbox/replaceGarbageBagCmd", "POST", {
    deviceId,
    enable: "1",
  });
  assertSuccess(rsp, "Change bag");
}

async function runResetBin(
  cfg: CatlinkConfig,
  deviceId: string,
  kind: DeviceApiKind,
): Promise<void> {
  if (kind === "scooper") {
    throw new Error("Reset is not supported on this Catlink model");
  }
  const rsp = await requestWithAuth(cfg, "token/litterbox/replaceGarbageBagCmd", "POST", {
    deviceId,
    enable: "0",
  });
  assertSuccess(rsp, "Reset");
}

export async function executeCatlinkAction(action: CatlinkAction): Promise<void> {
  const cfg = await getCatlinkConfig();
  if (!cfg) {
    throw new Error("catlink_not_configured");
  }

  const { device, kind } = await resolveDevice(cfg);
  if (!device.id) {
    throw new Error("Selected Catlink device has no id");
  }

  switch (action) {
    case "clean_now":
      await runCleanNow(cfg, device.id, kind);
      return;
    case "refill_litter":
      await runRefillLitter(cfg, device.id, kind);
      return;
    case "change_bag":
      await runChangeBag(cfg, device.id, kind);
      return;
    case "reset_bin":
      await runResetBin(cfg, device.id, kind);
      return;
    default:
      throw new Error("Unsupported action");
  }
}
