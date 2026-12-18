/** Pure helpers for staged calendar/wiki writes (no I/O). */

export const WRITE_TOOLS_NEEDING_APPROVAL = new Set([
  "create_event",
  "update_event",
  "delete_event",
  "create_wiki_page",
  "edit_wiki_section",
  "rewrite_wiki_page",
  "move_wiki_page",
  "delete_wiki_page",
  "save_skill",
]);

export type PendingWriteItem = {
  tool: string;
  args: Record<string, unknown>;
  /** Human one-liner for the review card (server-built, not model text). */
  label: string;
};

/** True when a staged approval's expiresAt is at or before `now`. */
export function isPendingApprovalExpired(expiresAt: string, now = Date.now()): boolean {
  const t = Date.parse(expiresAt);
  return Number.isFinite(t) && now >= t;
}

type ApprovalTurnLike = {
  role: string;
  pendingApproval?: { id: string; expiresAt: string };
  approvalResolved?: string;
};

/** Mark unused approvals past expiresAt as expired (does not mutate input). */
export function expireStaleApprovalsInTurns<T extends ApprovalTurnLike>(
  turns: T[],
  now = Date.now(),
): { turns: T[]; changed: boolean; expiredIds: string[] } {
  let changed = false;
  const expiredIds: string[] = [];
  const next = turns.map((t) => {
    if (
      t.role === "model" &&
      t.pendingApproval &&
      !t.approvalResolved &&
      isPendingApprovalExpired(t.pendingApproval.expiresAt, now)
    ) {
      changed = true;
      expiredIds.push(t.pendingApproval.id);
      return { ...t, approvalResolved: "expired" };
    }
    return t;
  });
  return { turns: next, changed, expiredIds };
}

/**
 * Stamp approvalResolved on model turns that reference `pendingId`.
 * Used after Approve/Deny so reload does not resurrect an open review card.
 */
export function markApprovalResolvedInTurns<T extends ApprovalTurnLike>(
  turns: T[],
  pendingId: string,
  resolution: string,
): { turns: T[]; changed: boolean } {
  let changed = false;
  const next = turns.map((t) => {
    if (
      t.role !== "model" ||
      t.pendingApproval?.id !== pendingId ||
      t.approvalResolved === resolution
    ) {
      return t;
    }
    changed = true;
    return { ...t, approvalResolved: resolution };
  });
  return { turns: next, changed };
}

export function formatPendingSummary(
  items: PendingWriteItem[],
  opts?: { maxBullets?: number },
): string {
  if (!items.length) return "No changes.";
  const maxBullets = opts?.maxBullets;
  const cal = items.filter(
    (i) =>
      i.tool === "create_event" || i.tool === "update_event" || i.tool === "delete_event",
  );
  const wiki = items.filter((i) => i.tool.includes("wiki") || i.tool === "save_skill");
  const other = items.filter((i) => !cal.includes(i) && !wiki.includes(i));
  const lines: string[] = [];
  let bullets = 0;
  let omitted = 0;

  const pushGroup = (title: string | null, group: PendingWriteItem[]) => {
    if (!group.length) return;
    if (title) {
      if (lines.length) lines.push("");
      lines.push(title);
    }
    for (const i of group) {
      if (maxBullets != null && bullets >= maxBullets) {
        omitted += 1;
        continue;
      }
      lines.push(`• ${i.label}`);
      bullets += 1;
    }
  };

  pushGroup("Calendar", cal);
  pushGroup("Wiki", wiki);
  pushGroup(null, other);

  if (omitted > 0) {
    lines.push(`…and ${omitted} more (Approve applies all ${items.length})`);
  }
  return lines.join("\n");
}

/** Short preview labels for common write tools (used when staging, before execute). */
export function previewWriteLabel(
  tool: string,
  args: Record<string, unknown>,
  timeZone: string,
): string {
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "");
  switch (tool) {
    case "create_event": {
      const title = s(args.summary) || "event";
      const when = s(args.start) || s(args.startDate) || "";
      return when ? `Add “${title}” · ${formatPreviewWhen(when, timeZone)}` : `Add “${title}”`;
    }
    case "update_event": {
      const title = s(args.summary) || s(args.eventId) || "event";
      return `Update “${title}”`;
    }
    case "delete_event": {
      const title = s(args.summary) || s(args.eventId) || "event";
      return `Delete “${title}”`;
    }
    case "create_wiki_page":
      return `Create “${s(args.title) || "untitled"}” (${s(args.category) || "notes"})`;
    case "edit_wiki_section":
      return previewEditWikiSectionLabel(args);
    case "rewrite_wiki_page": {
      const page = friendlyWikiPageName(s(args.path));
      const title = s(args.title);
      return title ? `Rewrite “${title}”` : `Rewrite ${page}`;
    }
    case "move_wiki_page":
      return `Move ${friendlyWikiPageName(s(args.path))} → ${friendlyWikiPageName(s(args.newPath))}`;
    case "delete_wiki_page":
      return `Delete ${friendlyWikiPageName(s(args.path))}`;
    case "save_skill":
      return `Save skill “${s(args.name) || "untitled"}”`;
    default:
      return tool;
  }
}

/** Human destination + content for staged wiki section edits (not "Replace section on path"). */
function previewEditWikiSectionLabel(args: Record<string, unknown>): string {
  const s = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : "");
  const section = s(args.section);
  const page = friendlyWikiPageName(s(args.path));
  const destination = section || page;
  const snippet = previewWikiTextSnippet(args.text);
  const mode = s(args.mode) === "replace" ? "replace" : "append";

  // Empty leftovers like "(No items currently)" are removals, not adds of that line.
  if (looksLikeWikiSectionRemoval(args.text)) {
    return `Remove item from ${quoteIfNeeded(destination)}`;
  }

  if (mode === "append" || looksLikeAdditiveWikiEdit(args.text)) {
    if (snippet) return `Add “${snippet}” to ${quoteIfNeeded(destination)}`;
    return `Add to ${quoteIfNeeded(destination)}`;
  }
  if (snippet) return `Update ${quoteIfNeeded(destination)} · ${snippet}`;
  return `Update ${quoteIfNeeded(destination)}`;
}

function quoteIfNeeded(name: string): string {
  if (!name) return "the page";
  if (/^[“"].*[”"]$/.test(name)) return name;
  return `“${name}”`;
}

/** people/rose.md → Rose; notes/gift-ideas.md → Gift ideas. */
export function friendlyWikiPageName(path: string): string {
  const clean = path.trim().replace(/^\/+/, "");
  if (!clean) return "the page";
  const base = clean.split("/").pop() || clean;
  const stem = base.replace(/\.md$/i, "").replace(/[-_]+/g, " ").trim();
  if (!stem) return clean;
  if (stem.toLowerCase() === "open-loops") return "open loops";
  return stem.replace(/\b\w/g, (c) => c.toUpperCase());
}

/** First meaningful line of staged wiki text for approval copy. */
export function previewWikiTextSnippet(text: unknown, maxLen = 56): string {
  if (typeof text !== "string") return "";
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.trim();
    if (!line) continue;
    line = line
      .replace(/^#{1,6}\s+/, "")
      .replace(/^>\s+/, "")
      .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
      .replace(/^\d+[.)]\s+/, "")
      .replace(/\*\*|__/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!line) continue;
    if (line.length <= maxLen) return line;
    return `${line.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
  }
  return "";
}

/**
 * Empty section text, or a leftover empty-list line such as "(No items currently)",
 * means the staged write is clearing items rather than adding one.
 */
function looksLikeWikiSectionRemoval(text: unknown): boolean {
  if (typeof text !== "string" || !text.trim()) return true;
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return true;
  return lines.every((line) => isEmptyWikiPlaceholderLine(line));
}

function isEmptyWikiPlaceholderLine(line: string): boolean {
  const stripped = line
    .replace(/^#{1,6}\s+/, "")
    .replace(/^>\s+/, "")
    .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "")
    .replace(/^\d+[.)]\s+/, "")
    .replace(/[*_`]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!stripped) return true;
  const inner = stripped
    .replace(/^[([{“"']+/, "")
    .replace(/[)\]}”"']+$/, "")
    .trim()
    .toLowerCase();
  return /^(no items?( currently)?|nothing( currently)?|none( currently)?|empty|n\/a)$/.test(
    inner,
  );
}

/**
 * Short checklist / wishlist-style payloads are almost always "add this item",
 * even when the model stages mode=replace. Keep approval copy human.
 */
function looksLikeAdditiveWikiEdit(text: unknown): boolean {
  if (typeof text !== "string") return false;
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length || lines.length > 3) return false;
  if (text.trim().length > 180) return false;
  const bulletish = lines.every((l) =>
    /^([-*+]|\d+[.)])\s+/.test(l) || l.length < 80,
  );
  return bulletish;
}

function formatPreviewWhen(value: string, timeZone: string): string {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split("-").map(Number);
    return new Intl.DateTimeFormat("en-US", {
      timeZone: "UTC",
      weekday: "short",
      month: "short",
      day: "numeric",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  }
  const hasOffset = /(Z|[+-]\d{2}:\d{2})$/.test(value);
  const date = new Date(hasOffset ? value : `${value}Z`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("en-US", {
    timeZone: hasOffset ? timeZone : "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}
