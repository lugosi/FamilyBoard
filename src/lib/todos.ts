import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { getDataDir } from "./data-dir";
import { getDefaultTimeZone } from "./google";
import {
  composeTodoChecklistPage,
  DEFAULT_SHOPPING_LIST_TITLE,
  emptyTodoPage,
  isTodoList,
  normalizeFamilyTodo,
  normalizeFamilyTodos,
  normalizeTodoDue,
  normalizeTodoOwner,
  parseTodoChecklist,
  sortTodos,
  TODOS_WIKI_PATH,
  type FamilyTodo,
  type FamilyTodoItem,
  type FamilyTodoKind,
} from "./todo-wiki-format";
import {
  parsePresenceMembersMarkdown,
  PRESENCE_MEMBERS_WIKI_PATH,
} from "./presence-members-format";
import { isWikilmGithubConfigured, readWikiPage, saveWikiPageRaw, WikiError } from "./wikilm-github";
import { parseFrontmatter } from "./wiki-format";

export type { FamilyTodo, FamilyTodoItem, FamilyTodoKind } from "./todo-wiki-format";
export { DEFAULT_SHOPPING_LIST_TITLE, TODOS_WIKI_PATH, isTodoList } from "./todo-wiki-format";

const TODOS_FILE = "todos.json";

type TodosFile = {
  todos: FamilyTodo[];
};

export type NewTodoItemInput = {
  title: string;
  url?: string;
};

export type NewTodoInput = {
  title: string;
  owner?: string;
  dueDate?: string;
  dueHint?: string;
  notes?: string;
  url?: string;
  sourceMessageId?: string;
  /** `list` creates a named checklist (shopping, packing, trip prep). */
  kind?: FamilyTodoKind;
  /** Seed line items when creating a list. */
  items?: NewTodoItemInput[];
};

export type UpdateTodoPatch = {
  title?: string;
  owner?: string | null;
  dueDate?: string | null;
  dueHint?: string | null;
  notes?: string | null;
  url?: string | null;
  done?: boolean;
  kind?: FamilyTodoKind;
};

export type UpdateTodoItemPatch = {
  title?: string;
  url?: string | null;
  done?: boolean;
};

export type AddListItemsResult = {
  list: FamilyTodo;
  items: FamilyTodoItem[];
  createdList: boolean;
};

function todayStamp(): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: getDefaultTimeZone(),
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function readJsonFile(): Promise<TodosFile> {
  const file = path.join(getDataDir(), TODOS_FILE);
  try {
    const raw = await fs.readFile(file, "utf-8");
    const parsed = JSON.parse(raw) as TodosFile;
    return { todos: Array.isArray(parsed.todos) ? parsed.todos : [] };
  } catch {
    return { todos: [] };
  }
}

async function writeJsonFile(data: TodosFile): Promise<void> {
  const dir = getDataDir();
  await fs.mkdir(dir, { recursive: true });
  const file = path.join(dir, TODOS_FILE);
  await fs.writeFile(file, JSON.stringify(data, null, 2), "utf-8");
}

async function loadWikiTodos(): Promise<{ todos: FamilyTodo[]; sha?: string; existed: boolean }> {
  try {
    const page = await readWikiPage(TODOS_WIKI_PATH);
    const { body } = parseFrontmatter(page.content);
    return { todos: parseTodoChecklist(body), sha: page.sha, existed: true };
  } catch (e) {
    if (e instanceof WikiError && e.code === "not_found") {
      return { todos: [], existed: false };
    }
    throw e;
  }
}

async function saveWikiTodos(todos: FamilyTodo[], sha?: string): Promise<void> {
  const content = composeTodoChecklistPage(todos, todayStamp());
  await saveWikiPageRaw({ path: TODOS_WIKI_PATH, content, sha });
}

/** Reload + retry once when another device wrote todos/list.md underneath us. */
async function withWikiTodoWriteRetry<T>(
  write: (todos: FamilyTodo[], sha?: string) => Promise<T>,
): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    const { todos, sha } = await ensureWikiSeeded();
    try {
      return await write(todos, sha);
    } catch (e) {
      if (attempt === 0 && e instanceof WikiError && e.code === "conflict") continue;
      throw e;
    }
  }
}

/** Prefer the wiki checklist when GitHub wiki is configured; else local JSON. */
async function wikiBackendEnabled(): Promise<boolean> {
  return isWikilmGithubConfigured();
}

async function ensureWikiSeeded(): Promise<{ todos: FamilyTodo[]; sha?: string }> {
  const loaded = await loadWikiTodos();
  if (loaded.existed) {
    const healed = normalizeFamilyTodos(loaded.todos);
    if (healed.changed) {
      try {
        await saveWikiTodos(healed.todos, loaded.sha);
        const again = await loadWikiTodos();
        return { todos: normalizeFamilyTodos(again.todos).todos, sha: again.sha };
      } catch {
        return { todos: healed.todos, sha: loaded.sha };
      }
    }
    return { todos: healed.todos, sha: loaded.sha };
  }

  // First time: migrate any leftover local JSON into the wiki page.
  const legacy = await readJsonFile();
  const seed = normalizeFamilyTodos(legacy.todos).todos;
  const content = seed.length
    ? composeTodoChecklistPage(seed, todayStamp())
    : emptyTodoPage(todayStamp());
  const saved = await saveWikiPageRaw({ path: TODOS_WIKI_PATH, content });
  if (seed.length) await writeJsonFile({ todos: [] });
  return { todos: seed, sha: saved.sha };
}

function buildTodoItem(input: NewTodoItemInput): FamilyTodoItem {
  return {
    id: randomUUID(),
    title: input.title.trim(),
    url: input.url?.trim() || undefined,
    done: false,
  };
}

function buildTodo(input: NewTodoInput): FamilyTodo {
  const due = normalizeTodoDue({ dueDate: input.dueDate, dueHint: input.dueHint });
  const kind: FamilyTodoKind | undefined =
    input.kind === "list" || (input.items && input.items.length > 0) ? "list" : input.kind;
  const items =
    kind === "list"
      ? (input.items ?? [])
          .filter((i) => i.title?.trim())
          .map((i) => buildTodoItem(i))
      : undefined;
  return normalizeFamilyTodo({
    id: randomUUID(),
    title: input.title.trim(),
    owner: normalizeTodoOwner(input.owner),
    dueDate: due.dueDate,
    dueHint: due.dueHint,
    notes: input.notes?.trim() || undefined,
    url: kind === "list" ? undefined : input.url?.trim() || undefined,
    sourceMessageId: input.sourceMessageId,
    kind,
    items: kind === "list" ? items ?? [] : undefined,
    done: false,
    createdAt: new Date().toISOString(),
  });
}

function ensureListItems(todo: FamilyTodo): FamilyTodoItem[] {
  todo.kind = "list";
  if (!todo.items) todo.items = [];
  return todo.items;
}

/** Find an open list by title (case-insensitive). */
export function findOpenListByTitle(
  todos: readonly FamilyTodo[],
  title: string,
): FamilyTodo | undefined {
  const want = title.trim().toLowerCase();
  if (!want) return undefined;
  return todos.find(
    (t) => !t.done && isTodoList(t) && t.title.trim().toLowerCase() === want,
  );
}

export async function listTodos(): Promise<FamilyTodo[]> {
  if (await wikiBackendEnabled()) {
    const { todos } = await ensureWikiSeeded();
    return sortTodos(todos);
  }
  const data = await readJsonFile();
  const healed = normalizeFamilyTodos(data.todos);
  if (healed.changed) {
    await writeJsonFile({ todos: healed.todos });
  }
  return sortTodos(healed.todos);
}

/**
 * Household people for the todo assignee picker.
 * Source of truth: wiki `people/members.md` (same roster as Who's home) —
 * never every `people/*` title (those include cats, folder pages, relationships).
 */
export async function listTodoAssigneeNames(): Promise<string[]> {
  if (!(await wikiBackendEnabled())) return [];
  try {
    const page = await readWikiPage(PRESENCE_MEMBERS_WIKI_PATH);
    return parsePresenceMembersMarkdown(page.content).map((m) => m.name);
  } catch {
    return [];
  }
}

export async function addTodo(input: NewTodoInput): Promise<FamilyTodo> {
  const todo = buildTodo(input);

  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      todos.push(todo);
      await saveWikiTodos(todos, sha);
      return todo;
    });
  }

  const data = await readJsonFile();
  data.todos.push(todo);
  await writeJsonFile(data);
  return todo;
}

export async function addTodos(items: NewTodoInput[]): Promise<FamilyTodo[]> {
  const cleaned = items.filter((i) => i.title?.trim());
  if (!cleaned.length) return [];

  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const added: FamilyTodo[] = [];
      for (const item of cleaned) {
        const todo = buildTodo(item);
        todos.push(todo);
        added.push(todo);
      }
      await saveWikiTodos(todos, sha);
      return added;
    });
  }

  const data = await readJsonFile();
  const added: FamilyTodo[] = [];
  for (const item of cleaned) {
    const todo = buildTodo(item);
    data.todos.push(todo);
    added.push(todo);
  }
  await writeJsonFile(data);
  return added;
}

export async function updateTodo(
  id: string,
  patch: UpdateTodoPatch,
): Promise<FamilyTodo | null> {
  const apply = (todo: FamilyTodo): FamilyTodo => {
    if (patch.title !== undefined && patch.title.trim()) {
      todo.title = patch.title.trim();
    }
    if (patch.owner !== undefined) {
      todo.owner =
        patch.owner === null || !String(patch.owner).trim()
          ? undefined
          : normalizeTodoOwner(String(patch.owner));
    }
    if (patch.dueDate !== undefined || patch.dueHint !== undefined) {
      const nextDate =
        patch.dueDate !== undefined
          ? patch.dueDate === null
            ? ""
            : String(patch.dueDate)
          : todo.dueDate ?? "";
      // Clearing dueDate also clears legacy dueHint unless a new dueHint was provided.
      const nextHint =
        patch.dueHint !== undefined
          ? patch.dueHint === null
            ? ""
            : String(patch.dueHint)
          : patch.dueDate !== undefined
            ? ""
            : todo.dueHint ?? "";
      const due = normalizeTodoDue({ dueDate: nextDate, dueHint: nextHint });
      todo.dueDate = due.dueDate;
      todo.dueHint = due.dueHint;
    }
    if (patch.notes !== undefined) {
      todo.notes =
        patch.notes === null || !String(patch.notes).trim()
          ? undefined
          : String(patch.notes).trim();
    }
    if (patch.url !== undefined) {
      todo.url =
        patch.url === null || !String(patch.url).trim()
          ? undefined
          : String(patch.url).trim();
    }
    if (patch.kind === "list") {
      todo.kind = "list";
      if (!todo.items) todo.items = [];
    } else if (patch.kind === "task") {
      todo.kind = "task";
      todo.items = undefined;
    }
    if (patch.done !== undefined) {
      todo.done = patch.done;
      todo.completedAt = patch.done ? todo.completedAt || new Date().toISOString() : undefined;
    }
    return todo;
  };

  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const todo = todos.find((t) => t.id === id);
      if (!todo) return null;
      apply(todo);
      await saveWikiTodos(todos, sha);
      return todo;
    });
  }

  const data = await readJsonFile();
  const todo = data.todos.find((t) => t.id === id);
  if (!todo) return null;
  apply(todo);
  await writeJsonFile(data);
  return todo;
}

export async function setTodoDone(
  id: string,
  done: boolean,
): Promise<FamilyTodo | null> {
  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const todo = todos.find((t) => t.id === id);
      if (!todo) return null;
      todo.done = done;
      todo.completedAt = done ? new Date().toISOString() : undefined;
      await saveWikiTodos(todos, sha);
      return todo;
    });
  }

  const data = await readJsonFile();
  const todo = data.todos.find((t) => t.id === id);
  if (!todo) return null;
  todo.done = done;
  todo.completedAt = done ? new Date().toISOString() : undefined;
  await writeJsonFile(data);
  return todo;
}

export async function removeTodo(id: string): Promise<boolean> {
  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const next = todos.filter((t) => t.id !== id);
      if (next.length === todos.length) return false;
      await saveWikiTodos(next, sha);
      return true;
    });
  }

  const data = await readJsonFile();
  const next = data.todos.filter((t) => t.id !== id);
  if (next.length === data.todos.length) return false;
  await writeJsonFile({ todos: next });
  return true;
}

export async function clearCompletedTodos(): Promise<{ removed: number }> {
  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const next = todos.filter((t) => !t.done);
      const removed = todos.length - next.length;
      if (removed > 0) await saveWikiTodos(next, sha);
      return { removed };
    });
  }

  const data = await readJsonFile();
  const next = data.todos.filter((t) => !t.done);
  const removed = data.todos.length - next.length;
  if (removed > 0) await writeJsonFile({ todos: next });
  return { removed };
}

/**
 * Append line items to a named open checklist list (create the list if missing).
 * Used for shopping, packing, trip prep — never creates one top-level todo per item.
 */
export async function addItemsToList(input: {
  listTitle: string;
  items: NewTodoItemInput[];
  owner?: string;
  dueDate?: string;
  dueHint?: string;
  notes?: string;
}): Promise<AddListItemsResult> {
  const listTitle = input.listTitle.trim() || DEFAULT_SHOPPING_LIST_TITLE;
  const cleaned = input.items.filter((i) => i.title?.trim());
  if (!cleaned.length) {
    throw new Error("At least one list item title is required");
  }

  const apply = (todos: FamilyTodo[]): AddListItemsResult => {
    let createdList = false;
    let list = findOpenListByTitle(todos, listTitle);
    if (!list) {
      list = buildTodo({
        title: listTitle,
        owner: input.owner,
        dueDate: input.dueDate,
        dueHint: input.dueHint,
        notes: input.notes,
        kind: "list",
        items: [],
      });
      todos.push(list);
      createdList = true;
    } else {
      ensureListItems(list);
      if (input.owner?.trim()) list.owner = normalizeTodoOwner(input.owner);
      if (input.dueDate !== undefined || input.dueHint !== undefined) {
        const due = normalizeTodoDue({
          dueDate: input.dueDate ?? list.dueDate,
          dueHint: input.dueHint ?? list.dueHint,
        });
        list.dueDate = due.dueDate;
        list.dueHint = due.dueHint;
      }
      if (input.notes?.trim()) list.notes = input.notes.trim();
    }
    const added: FamilyTodoItem[] = [];
    for (const raw of cleaned) {
      const item = buildTodoItem(raw);
      ensureListItems(list).push(item);
      added.push(item);
    }
    return { list, items: added, createdList };
  };

  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const result = apply(todos);
      await saveWikiTodos(todos, sha);
      return result;
    });
  }

  const data = await readJsonFile();
  const result = apply(data.todos);
  await writeJsonFile(data);
  return result;
}

export async function addTodoItem(
  listId: string,
  input: NewTodoItemInput,
): Promise<{ list: FamilyTodo; item: FamilyTodoItem } | null> {
  if (!input.title?.trim()) return null;

  const apply = (todos: FamilyTodo[]): { list: FamilyTodo; item: FamilyTodoItem } | null => {
    const list = todos.find((t) => t.id === listId);
    if (!list) return null;
    const item = buildTodoItem(input);
    ensureListItems(list).push(item);
    return { list, item };
  };

  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const result = apply(todos);
      if (!result) return null;
      await saveWikiTodos(todos, sha);
      return result;
    });
  }

  const data = await readJsonFile();
  const result = apply(data.todos);
  if (!result) return null;
  await writeJsonFile(data);
  return result;
}

export async function updateTodoItem(
  listId: string,
  itemId: string,
  patch: UpdateTodoItemPatch,
): Promise<{ list: FamilyTodo; item: FamilyTodoItem } | null> {
  const apply = (todos: FamilyTodo[]): { list: FamilyTodo; item: FamilyTodoItem } | null => {
    const list = todos.find((t) => t.id === listId);
    if (!list) return null;
    const item = ensureListItems(list).find((i) => i.id === itemId);
    if (!item) return null;
    if (patch.title !== undefined && patch.title.trim()) item.title = patch.title.trim();
    if (patch.url !== undefined) {
      item.url =
        patch.url === null || !String(patch.url).trim()
          ? undefined
          : String(patch.url).trim();
    }
    if (patch.done !== undefined) {
      item.done = patch.done;
      item.completedAt = patch.done ? item.completedAt || new Date().toISOString() : undefined;
    }
    return { list, item };
  };

  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const result = apply(todos);
      if (!result) return null;
      await saveWikiTodos(todos, sha);
      return result;
    });
  }

  const data = await readJsonFile();
  const result = apply(data.todos);
  if (!result) return null;
  await writeJsonFile(data);
  return result;
}

export async function setTodoItemDone(
  listId: string,
  itemId: string,
  done: boolean,
): Promise<{ list: FamilyTodo; item: FamilyTodoItem } | null> {
  return updateTodoItem(listId, itemId, { done });
}

export async function removeTodoItem(
  listId: string,
  itemId: string,
): Promise<{ list: FamilyTodo; removed: boolean } | null> {
  const apply = (todos: FamilyTodo[]): { list: FamilyTodo; removed: boolean } | null => {
    const list = todos.find((t) => t.id === listId);
    if (!list) return null;
    const items = ensureListItems(list);
    const next = items.filter((i) => i.id !== itemId);
    if (next.length === items.length) return { list, removed: false };
    list.items = next;
    return { list, removed: true };
  };

  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const result = apply(todos);
      if (!result) return null;
      if (result.removed) await saveWikiTodos(todos, sha);
      return result;
    });
  }

  const data = await readJsonFile();
  const result = apply(data.todos);
  if (!result) return null;
  if (result.removed) await writeJsonFile(data);
  return result;
}

/** Clear checked-off line items on a list (keep the list open). */
export async function clearCheckedTodoItems(
  listId: string,
): Promise<{ list: FamilyTodo; removed: number } | null> {
  const apply = (todos: FamilyTodo[]): { list: FamilyTodo; removed: number } | null => {
    const list = todos.find((t) => t.id === listId);
    if (!list) return null;
    const items = ensureListItems(list);
    const next = items.filter((i) => !i.done);
    const removed = items.length - next.length;
    list.items = next;
    return { list, removed };
  };

  if (await wikiBackendEnabled()) {
    return withWikiTodoWriteRetry(async (todos, sha) => {
      const result = apply(todos);
      if (!result) return null;
      if (result.removed > 0) await saveWikiTodos(todos, sha);
      return result;
    });
  }

  const data = await readJsonFile();
  const result = apply(data.todos);
  if (!result) return null;
  if (result.removed > 0) await writeJsonFile(data);
  return result;
}
