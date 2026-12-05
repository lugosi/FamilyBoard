import { createHash, randomBytes } from "crypto";
import fs from "fs/promises";
import path from "path";
import { getDataDir } from "./data-dir";
import type { GoogleSignInIdentity } from "./google-signin";

const SESSIONS_FILE = "google-signin-sessions.json";
/** Match household gate cookie TTL (7 days). */
export const GOOGLE_SIGNIN_SESSION_TTL_MS = 60 * 60 * 24 * 7 * 1000;
const MAX_SESSIONS = 64;

export type GoogleSignInSession = {
  /** SHA-256 hex of the cookie token. */
  hash: string;
  sub: string;
  email: string;
  name: string;
  picture?: string;
  createdAt: string;
  expiresAt: string;
};

type SessionStore = {
  sessions: GoogleSignInSession[];
};

type MemoryCache = {
  /** hash → session */
  byHash: Map<string, GoogleSignInSession>;
  loadedAt: number;
};

let memory: MemoryCache | null = null;

function sessionsPath(): string {
  return path.join(getDataDir(), SESSIONS_FILE);
}

export function hashGoogleSignInToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function mintGoogleSignInToken(): string {
  return randomBytes(32).toString("base64url");
}

function emptyStore(): SessionStore {
  return { sessions: [] };
}

async function readStore(): Promise<SessionStore | null> {
  try {
    const raw = await fs.readFile(sessionsPath(), "utf-8");
    const parsed = JSON.parse(raw) as SessionStore;
    if (!parsed || !Array.isArray(parsed.sessions)) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeStore(store: SessionStore): Promise<void> {
  const file = sessionsPath();
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(store, null, 2), "utf-8");
  await fs.rename(tmp, file);
}

function prune(store: SessionStore, now: number): SessionStore {
  const sessions = store.sessions
    .filter((s) => Date.parse(s.expiresAt) > now)
    .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))
    .slice(0, MAX_SESSIONS);
  return { sessions };
}

function toMemory(store: SessionStore): MemoryCache {
  const byHash = new Map<string, GoogleSignInSession>();
  for (const s of store.sessions) {
    byHash.set(s.hash, s);
  }
  return { byHash, loadedAt: Date.now() };
}

async function loadCache(): Promise<MemoryCache> {
  if (memory && Date.now() - memory.loadedAt < 5_000) {
    return memory;
  }
  const now = Date.now();
  let store = (await readStore()) ?? emptyStore();
  const pruned = prune(store, now);
  if (pruned.sessions.length !== store.sessions.length) {
    store = pruned;
    await writeStore(store);
  }
  memory = toMemory(store);
  return memory;
}

/** Create a Sign-In session; returns the raw token for the `fb_user` cookie. */
export async function createGoogleSignInSession(
  identity: GoogleSignInIdentity,
): Promise<{ token: string; maxAgeSeconds: number; session: GoogleSignInSession }> {
  const token = mintGoogleSignInToken();
  const hash = hashGoogleSignInToken(token);
  const now = Date.now();
  let store = (await readStore()) ?? emptyStore();
  const session: GoogleSignInSession = {
    hash,
    sub: identity.sub,
    email: identity.email,
    name: identity.name,
    picture: identity.picture,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + GOOGLE_SIGNIN_SESSION_TTL_MS).toISOString(),
  };
  store.sessions.unshift(session);
  store = prune(store, now);
  await writeStore(store);
  memory = toMemory(store);
  return {
    token,
    maxAgeSeconds: Math.floor(GOOGLE_SIGNIN_SESSION_TTL_MS / 1000),
    session,
  };
}

export async function getGoogleSignInSession(
  token: string | undefined,
): Promise<GoogleSignInSession | null> {
  if (!token || token.length < 16 || token.length > 128) return null;
  const hash = hashGoogleSignInToken(token);
  const cache = await loadCache();
  let session = cache.byHash.get(hash);
  if (!session) {
    memory = null;
    const fresh = await loadCache();
    session = fresh.byHash.get(hash);
  }
  if (!session) return null;
  if (Date.parse(session.expiresAt) <= Date.now()) {
    cache.byHash.delete(hash);
    return null;
  }
  return session;
}

export async function isValidGoogleSignInSession(
  token: string | undefined,
): Promise<boolean> {
  return (await getGoogleSignInSession(token)) != null;
}

export async function revokeGoogleSignInSession(
  token: string | undefined,
): Promise<boolean> {
  if (!token) return false;
  const hash = hashGoogleSignInToken(token);
  let store = (await readStore()) ?? emptyStore();
  const before = store.sessions.length;
  store.sessions = store.sessions.filter((s) => s.hash !== hash);
  if (store.sessions.length === before) return false;
  store = prune(store, Date.now());
  await writeStore(store);
  memory = toMemory(store);
  return true;
}
