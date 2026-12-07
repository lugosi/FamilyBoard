/** Pure parse/serialize and sorting for the wiki-backed todo checklist (no I/O). */

/** Line item inside a list todo (shopping / packing / similar). */
export type FamilyTodoItem = {
  id: string;
  title: string;
  done: boolean;
  /** Optional product / reference link for this line item. */
  url?: string;
  completedAt?: string;
};

export type FamilyTodoKind = "task" | "list";

export type FamilyTodo = {
  id: string;
  title: string;
  /**
   * One or more household assignees, stored as a comma-separated string
   * (e.g. "Caroline" or "Hugo, Caroline"). Prefer `parseTodoOwners` /
   * `formatTodoOwners` over hand-splitting.
   */
  owner?: string;
  /** Structured due date (YYYY-MM-DD in family timezone). */
  dueDate?: string;
  /** Optional free-text timing fallback for legacy items or vague dates. */
  dueHint?: string;
  notes?: string;
  /** Optional product / reference link (Amazon search, store page, …). */
  url?: string;
  sourceMessageId?: string;
  /**
   * `list` = named container with nested line items (shopping, packing, trip prep).
   * Omit or `task` = ordinary chore. Presence of `items` also implies list.
   */
  kind?: FamilyTodoKind;
  /** Nested checklist lines when `kind` is `list`. */
  items?: FamilyTodoItem[];
  done: boolean;
  completedAt?: string;
  createdAt: string;
};

export type TodoDueStatus = "overdue" | "today" | "soon" | "upcoming" | "none";

export const TODOS_WIKI_PATH = "todos/list.md";
/** Default open shopping list title when shopping skill does not name a list. */
export const DEFAULT_SHOPPING_LIST_TITLE = "Shopping";

const META_RE = /<!--\s*fb:([^>]*)-->\s*$/;
const ITEM_RE = /^(\s*)- \[([ xX])\]\s+(.+?)\s*$/;
const MD_LINK_RE = /^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/i;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Nested GFM tasks use at least two spaces (or a tab) of indent. */
const NESTED_INDENT_RE = /^(?:  |\t)/;

export function isTodoList(todo: Pick<FamilyTodo, "kind" | "items">): boolean {
  return todo.kind === "list" || (Array.isArray(todo.items) && todo.items.length > 0);
}

/** Titles that usually name a checklist (shopping / packing / trip), not a single chore. */
const CHECKLIST_TITLE_RE =
  /\b(list|lists|shopping|courses|épicerie|epicerie|grocer(?:y|ies)?|packing|pack\b|wishlist|black\s*friday|errands)\b/i;

export function looksLikeChecklistTitle(title: string): boolean {
  return CHECKLIST_TITLE_RE.test(title.trim());
}

/**
 * Split free-text notes into checklist line items when they look like a
 * grocery/packing dump (newlines or short comma-separated phrases) rather than
 * a prose note like "via school portal".
 */
export function splitNotesIntoListItems(notes: string | undefined | null): string[] | null {
  const trimmed = notes?.trim();
  if (!trimmed) return null;

  const fromLines = trimmed
    .split(/\n+/)
    .map((line) =>
      line
        .replace(/^[-*]\s*\[[ xX]?\]\s*/, "")
        .replace(/^[-*]\s+/, "")
        .trim(),
    )
    .filter(Boolean);
  if (fromLines.length >= 2) return fromLines;

  const fromCommas = trimmed
    .split(/[,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (fromCommas.length < 2) return null;
  // Reject prose: long chunks or sentence punctuation inside a part.
  if (fromCommas.some((p) => p.length > 40 || /[.!?]/.test(p))) return null;
  return fromCommas;
}

/**
 * Heal legacy shapes: chores whose notes are a comma/newline item dump become
 * `kind=list` with nested items; notes that only repeat the title are dropped.
 * Returns the same object when nothing changes.
 */
export function normalizeFamilyTodo(todo: FamilyTodo): FamilyTodo {
  const title = todo.title.trim();
  let notes = todo.notes?.trim() || undefined;
  if (notes && notes.toLowerCase() === title.toLowerCase()) {
    notes = undefined;
  }

  let kind = todo.kind;
  let items = todo.items;
  const hasItems = (items?.length ?? 0) > 0;

  if (!hasItems) {
    const split = splitNotesIntoListItems(notes);
    if (
      split &&
      (looksLikeChecklistTitle(title) || split.length >= 3 || (todo.kind === "list" && split.length >= 2))
    ) {
      kind = "list";
      items = split.map((itemTitle, i) => ({
        id: `${todo.id}-item-${i}`,
        title: itemTitle,
        done: false,
      }));
      notes = undefined;
    } else if (todo.kind === "list" && !items) {
      items = [];
    }
  }

  if (notes === todo.notes && kind === todo.kind && items === todo.items) {
    return todo;
  }
  return { ...todo, title: title || todo.title, notes, kind, items };
}

/** Apply {@link normalizeFamilyTodo} across a list; `changed` when any row was healed. */
export function normalizeFamilyTodos(todos: readonly FamilyTodo[]): {
  todos: FamilyTodo[];
  changed: boolean;
} {
  let changed = false;
  const next = todos.map((t) => {
    const n = normalizeFamilyTodo(t);
    if (n !== t) changed = true;
    return n;
  });
  return { todos: next, changed };
}

export function todoListProgress(todo: Pick<FamilyTodo, "items">): {
  total: number;
  done: number;
  open: number;
} {
  const items = todo.items ?? [];
  const done = items.filter((i) => i.done).length;
  return { total: items.length, done, open: items.length - done };
}

export function isValidDateKey(value: string | undefined | null): value is string {
  if (!value) return false;
  const m = value.trim().match(ISO_DATE_RE);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const check = new Date(Date.UTC(y, mo - 1, d));
  return (
    check.getUTCFullYear() === y &&
    check.getUTCMonth() === mo - 1 &&
    check.getUTCDate() === d
  );
}

/** Split a stored owner string into unique display names (preserves first casing). */
export function parseTodoOwners(raw: string | undefined | null): string[] {
  if (!raw) return [];
  const seen = new Map<string, string>();
  for (const part of raw.split(/[,&/|]+/)) {
    const clean = part
      .trim()
      .replace(/^@+/, "")
      .replace(/[;>\r\n]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 48);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) seen.set(key, clean);
  }
  return [...seen.values()];
}

/** Join assignee names for storage / meta (`owner=`). */
export function formatTodoOwners(names: Iterable<string>): string | undefined {
  const owners = parseTodoOwners([...names].join(", "));
  if (!owners.length) return undefined;
  // Cap total length so checklist meta stays readable.
  let out = owners[0];
  for (let i = 1; i < owners.length; i++) {
    const next = `${out}, ${owners[i]}`;
    if (next.length > 96) break;
    out = next;
  }
  return out;
}

export function normalizeTodoOwner(raw: string | undefined | null): string | undefined {
  return formatTodoOwners(parseTodoOwners(raw));
}

/** True when `todo.owner` includes `name` (case-insensitive). */
export function todoHasOwner(
  todo: Pick<FamilyTodo, "owner">,
  name: string | undefined | null,
): boolean {
  const want = name?.trim().toLowerCase();
  if (!want) return false;
  return parseTodoOwners(todo.owner).some((o) => o.toLowerCase() === want);
}

export function normalizeTodoDue(input: {
  dueDate?: string | null;
  dueHint?: string | null;
}): { dueDate?: string; dueHint?: string } {
  const rawDate = input.dueDate?.trim() || "";
  const rawHint = input.dueHint?.trim() || "";
  if (rawDate) {
    if (isValidDateKey(rawDate)) return { dueDate: rawDate };
    return { dueHint: rawHint || rawDate };
  }
  if (rawHint) {
    if (isValidDateKey(rawHint)) return { dueDate: rawHint };
    return { dueHint: rawHint };
  }
  return {};
}

type ParsedMeta = Partial<FamilyTodo> & Partial<Pick<FamilyTodoItem, "id" | "url" | "completedAt">>;

function parseMeta(raw: string): ParsedMeta {
  const out: ParsedMeta = {};
  for (const part of raw.split(";")) {
    const [k, ...rest] = part.split("=");
    const key = k?.trim();
    const val = rest.join("=").trim();
    if (!key || !val) continue;
    if (key === "id") out.id = val;
    else if (key === "owner") out.owner = normalizeTodoOwner(val);
    else if (key === "dueDate" || key === "due") {
      if (isValidDateKey(val)) out.dueDate = val;
      else out.dueHint = val;
    } else if (key === "notes") out.notes = val;
    else if (key === "url") out.url = val;
    else if (key === "src") out.sourceMessageId = val;
    else if (key === "completed") out.completedAt = val;
    else if (key === "created") out.createdAt = val;
    else if (key === "kind" && (val === "list" || val === "task")) out.kind = val;
  }
  return out;
}

function sanitizeMetaValue(v: string): string {
  return v.replace(/[;>\r\n]+/g, " ").replace(/\s+/g, " ").trim();
}

function encodeMeta(t: FamilyTodo): string {
  const bits = [`id=${t.id}`, `created=${t.createdAt}`];
  if (isTodoList(t)) bits.push("kind=list");
  const owner = normalizeTodoOwner(t.owner);
  if (owner) bits.push(`owner=${sanitizeMetaValue(owner)}`);
  const due = t.dueDate?.trim() || t.dueHint?.trim();
  if (due) bits.push(`due=${sanitizeMetaValue(due)}`);
  if (t.notes) bits.push(`notes=${sanitizeMetaValue(t.notes)}`);
  if (t.url) bits.push(`url=${t.url.replace(/[;>\r\n]/g, "")}`);
  if (t.sourceMessageId) bits.push(`src=${t.sourceMessageId.replace(/[;>\r\n]/g, "")}`);
  if (t.done && t.completedAt) bits.push(`completed=${t.completedAt.replace(/[;>\r\n]/g, "")}`);
  return `<!-- fb:${bits.join(";")} -->`;
}

function encodeItemMeta(item: FamilyTodoItem): string {
  const bits = [`id=${item.id}`];
  if (item.url) bits.push(`url=${item.url.replace(/[;>\r\n]/g, "")}`);
  if (item.done && item.completedAt) {
    bits.push(`completed=${item.completedAt.replace(/[;>\r\n]/g, "")}`);
  }
  return `<!-- fb:${bits.join(";")} -->`;
}

/** Prefer a markdown link in the visible title when a URL is set. */
export function formatTodoTitleForChecklist(
  t: Pick<FamilyTodo, "title" | "url"> | Pick<FamilyTodoItem, "title" | "url">,
): string {
  const title = t.title.trim();
  if (!t.url?.trim()) return title;
  if (MD_LINK_RE.test(title)) return title;
  return `[${title}](${t.url.trim()})`;
}

/** Visible checklist body (title + optional @Owner(s) + optional due date). */
export function formatTodoVisibleForChecklist(t: FamilyTodo): string {
  const parts = [formatTodoTitleForChecklist(t)];
  const owners = parseTodoOwners(t.owner);
  if (owners.length) parts.push(owners.map((o) => `@${o}`).join(", "));
  const due = t.dueDate?.trim() || t.dueHint?.trim();
  if (due) parts.push(`due ${due}`);
  return parts.join(" · ");
}

function parseVisibleLine(raw: string): {
  title: string;
  url?: string;
  owner?: string;
  dueDate?: string;
  dueHint?: string;
} {
  let rest = raw.trim();
  let owner: string | undefined;
  let dueDate: string | undefined;
  let dueHint: string | undefined;

  // Strip trailing ` · @Owner` and ` · due <date/text>` badges in either order.
  for (let i = 0; i < 2; i++) {
    const dueMatch = rest.match(/\s+·\s+due\s+([^·]+)$/i);
    if (dueMatch && !dueDate && !dueHint) {
      const val = dueMatch[1].trim();
      if (isValidDateKey(val)) dueDate = val;
      else if (val) dueHint = val;
      rest = rest.slice(0, dueMatch.index).trim();
      continue;
    }
    const ownerMatch = rest.match(/\s+·\s+(@[^·]+)$/);
    if (ownerMatch && !owner) {
      // `@Hugo, @Caroline` or legacy `@Hugo, Caroline`
      owner = normalizeTodoOwner(ownerMatch[1].replace(/@/g, " "));
      rest = rest.slice(0, ownerMatch.index).trim();
      continue;
    }
    break;
  }

  const md = rest.match(MD_LINK_RE);
  if (md) {
    return {
      title: md[1].trim(),
      url: md[2].trim(),
      owner,
      dueDate,
      dueHint,
    };
  }
  return { title: rest, owner, dueDate, dueHint };
}

function buildTodoItem(
  visible: { title: string; url?: string },
  meta: ParsedMeta,
  done: boolean,
  legacyIndex: number,
): FamilyTodoItem {
  return {
    id: meta.id || `legacy-item-${legacyIndex}-${visible.title.slice(0, 24)}`,
    title: visible.title,
    url: meta.url || visible.url,
    done,
    completedAt: done ? meta.completedAt : undefined,
  };
}

export function parseTodoChecklist(body: string): FamilyTodo[] {
  const todos: FamilyTodo[] = [];
  let nestedIndex = 0;
  for (const line of body.split("\n")) {
    const m = line.match(ITEM_RE);
    if (!m) continue;
    const indent = m[1] ?? "";
    const nested = NESTED_INDENT_RE.test(indent);
    const done = m[2].toLowerCase() === "x";
    let rest = m[3].trim();
    let meta: ParsedMeta = {};
    const mm = rest.match(META_RE);
    if (mm) {
      meta = parseMeta(mm[1]);
      rest = rest.slice(0, mm.index).trim();
    }
    if (!rest) continue;
    const visible = parseVisibleLine(rest);
    if (!visible.title) continue;

    if (nested) {
      const parent = todos[todos.length - 1];
      if (!parent) continue;
      parent.kind = "list";
      if (!parent.items) parent.items = [];
      parent.items.push(buildTodoItem(visible, meta, done, nestedIndex++));
      continue;
    }

    nestedIndex = 0;
    const dueDate = visible.dueDate || meta.dueDate;
    const dueHint = dueDate ? undefined : visible.dueHint || meta.dueHint;
    const kind: FamilyTodoKind | undefined =
      meta.kind === "list" ? "list" : meta.kind === "task" ? "task" : undefined;
    todos.push({
      id: meta.id || `legacy-${todos.length}-${visible.title.slice(0, 24)}`,
      title: visible.title,
      owner: visible.owner || meta.owner,
      dueDate,
      dueHint,
      notes: meta.notes,
      url: meta.url || visible.url,
      sourceMessageId: meta.sourceMessageId,
      kind,
      items: kind === "list" ? [] : undefined,
      done,
      completedAt: done ? meta.completedAt : undefined,
      createdAt: meta.createdAt || new Date(0).toISOString(),
    });
  }
  return todos;
}

function composeTodoLines(todos: FamilyTodo[], checked: boolean): string[] {
  const lines: string[] = [];
  const mark = checked ? "x" : " ";
  for (const t of todos) {
    lines.push(`- [${mark}] ${formatTodoVisibleForChecklist(t)} ${encodeMeta(t)}`);
    if (isTodoList(t)) {
      for (const item of t.items ?? []) {
        const itemMark = item.done ? "x" : " ";
        lines.push(
          `  - [${itemMark}] ${formatTodoTitleForChecklist(item)} ${encodeItemMeta(item)}`,
        );
      }
    }
  }
  return lines;
}

/** Open first (soonest dueDate → dueHint → newest created), then Done (most recent first). */
export function sortTodos(todos: readonly FamilyTodo[]): FamilyTodo[] {
  return [...todos].sort((a, b) => {
    if (a.done !== b.done) return a.done ? 1 : -1;
    if (!a.done) {
      // Open lists without a due date float near the top (after due-dated chores).
      const aList = isTodoList(a) ? 1 : 0;
      const bList = isTodoList(b) ? 1 : 0;
      const aDate = a.dueDate || "";
      const bDate = b.dueDate || "";
      if (aDate && bDate) {
        const cmp = aDate.localeCompare(bDate);
        if (cmp !== 0) return cmp;
      } else if (aDate !== bDate) {
        return aDate ? -1 : 1;
      } else if (aList !== bList) {
        return bList - aList;
      }
      const aHint = a.dueHint ? 1 : 0;
      const bHint = b.dueHint ? 1 : 0;
      if (aHint !== bHint) return bHint - aHint;
      return b.createdAt.localeCompare(a.createdAt);
    }
    const aDoneAt = a.completedAt || a.createdAt;
    const bDoneAt = b.completedAt || b.createdAt;
    return bDoneAt.localeCompare(aDoneAt);
  });
}

function dateKeyToUtcMs(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function getTodoDueStatus(
  todo: Pick<FamilyTodo, "dueDate" | "done">,
  todayKey: string,
): TodoDueStatus {
  if (todo.done || !todo.dueDate || !isValidDateKey(todo.dueDate) || !isValidDateKey(todayKey)) {
    return "none";
  }
  if (todo.dueDate < todayKey) return "overdue";
  if (todo.dueDate === todayKey) return "today";
  const diffDays = Math.round((dateKeyToUtcMs(todo.dueDate) - dateKeyToUtcMs(todayKey)) / 86_400_000);
  return diffDays <= 3 ? "soon" : "upcoming";
}

export function formatTodoDueLabel(dueDate: string, todayKey?: string): string {
  if (!isValidDateKey(dueDate)) return dueDate;
  if (todayKey && isValidDateKey(todayKey)) {
    const diffDays = Math.round((dateKeyToUtcMs(dueDate) - dateKeyToUtcMs(todayKey)) / 86_400_000);
    if (diffDays === 0) return "Today";
    if (diffDays === 1) return "Tomorrow";
    if (diffDays === -1) return "Yesterday";
  }
  const [y, m, d] = dueDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const sameYear = todayKey && isValidDateKey(todayKey) && todayKey.slice(0, 4) === dueDate.slice(0, 4);
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    weekday: "short",
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
  }).format(dt);
}

export function composeTodoChecklistPage(todos: FamilyTodo[], updated: string): string {
  const sorted = sortTodos(todos);
  const open = sorted.filter((t) => !t.done);
  const done = sorted.filter((t) => t.done);
  const lines: string[] = [
    "---",
    "title: Todos",
    "summary: Family tasks and checklist lists with owner and due date",
    "tags: [todos]",
    `updated: ${updated}`,
    "---",
    "",
    "# Todos",
    "",
    "Family tasks and named lists (shopping, packing, trip prep). Added only when asked.",
    "",
    "## Open",
    "",
  ];
  if (!open.length) lines.push("_Nothing open._", "");
  else {
    lines.push(...composeTodoLines(open, false), "");
  }
  lines.push("## Done", "");
  if (!done.length) lines.push("_Nothing finished yet._", "");
  else {
    lines.push(...composeTodoLines(done, true), "");
  }
  return lines.join("\n");
}

export function emptyTodoPage(updated: string): string {
  return composeTodoChecklistPage([], updated);
}
