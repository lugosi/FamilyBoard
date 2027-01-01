import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { getDataDir } from "./data-dir";
import type { ChatWikiSubject, UnsureWikiSaveView } from "./agent-topic-focus";

const PENDING_DIR = "agent-unsure-wiki-saves";
const TTL_MS = 30 * 60 * 1000;

export type UnsureWikiSaveBatch = {
  id: string;
  createdAt: string;
  expiresAt: string;
  channel: "board" | "slack";
  conversationKey?: string;
  timeZone?: string;
  redirectUri: string;
  tool: string;
  args: Record<string, unknown>;
  proposed: string;
  subjects: ChatWikiSubject[];
  contextOwnerId?: string;
  untrustedInput?: boolean;
  wikiReads: Record<string, { path: string; sha: string }>;
  status: "pending" | "saved" | "skipped" | "expired";
};

function pendingDir(): string {
  return path.join(getDataDir(), PENDING_DIR);
}

function fileFor(id: string): string {
  return path.join(pendingDir(), `${id}.json`);
}

async function ensureDir(): Promise<void> {
  await fs.mkdir(pendingDir(), { recursive: true });
}

export function unsureWikiSaveView(batch: UnsureWikiSaveBatch): UnsureWikiSaveView {
  return {
    id: batch.id,
    proposed: batch.proposed,
    subjects: batch.subjects.map(({ id, label }) => ({ id, label })),
    expiresAt: batch.expiresAt,
  };
}

export function isUnsureWikiSaveExpired(expiresAt: string, now = Date.now()): boolean {
  const t = Date.parse(expiresAt);
  return Number.isFinite(t) && now >= t;
}

export async function readUnsureWikiSave(id: string): Promise<UnsureWikiSaveBatch | null> {
  try {
    const raw = await fs.readFile(fileFor(id), "utf-8");
    return JSON.parse(raw) as UnsureWikiSaveBatch;
  } catch {
    return null;
  }
}

async function writeUnsureWikiSave(batch: UnsureWikiSaveBatch): Promise<void> {
  await ensureDir();
  await fs.writeFile(fileFor(batch.id), JSON.stringify(batch, null, 2), "utf-8");
}

export async function saveUnsureWikiSave(input: {
  channel: "board" | "slack";
  conversationKey?: string;
  timeZone?: string;
  redirectUri: string;
  tool: string;
  args: Record<string, unknown>;
  proposed: string;
  subjects: ChatWikiSubject[];
  contextOwnerId?: string;
  untrustedInput?: boolean;
  wikiReads: Map<string, { path: string; sha: string }>;
}): Promise<UnsureWikiSaveBatch> {
  const now = Date.now();
  const batch: UnsureWikiSaveBatch = {
    id: randomUUID(),
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + TTL_MS).toISOString(),
    channel: input.channel,
    conversationKey: input.conversationKey,
    timeZone: input.timeZone,
    redirectUri: input.redirectUri,
    tool: input.tool,
    args: input.args,
    proposed: input.proposed,
    subjects: input.subjects,
    contextOwnerId: input.contextOwnerId,
    untrustedInput: input.untrustedInput,
    wikiReads: Object.fromEntries(input.wikiReads),
    status: "pending",
  };
  await writeUnsureWikiSave(batch);
  return batch;
}

export async function markUnsureWikiSave(
  id: string,
  status: "saved" | "skipped" | "expired",
): Promise<UnsureWikiSaveBatch | null> {
  const batch = await readUnsureWikiSave(id);
  if (!batch) return null;
  batch.status = status;
  await writeUnsureWikiSave(batch);
  return batch;
}
