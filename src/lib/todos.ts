import fs from "fs/promises";
import path from "path";
import { randomUUID } from "crypto";
import { getDataDir } from "./data-dir";
import { getDefaultTimeZone } from "./google";
import {
  composeTodoChecklistPage,
  emptyTodoPage,
  normalizeTodoDue,
  normalizeTodoOwner,
  parseTodoChecklist,
  sortTodos,
  TODOS_WIKI_PATH,
  type FamilyTodo,
} from "./todo-wiki-format";
import {
  parsePresenceMembersMarkdown,
  PRESENCE_MEMBERS_WIKI_PATH,
} from "./presence-members-format";
import { isWikilmGithubConfigured, readWikiPage, saveWikiPageRaw, WikiError } from "./wikilm-github";
import { parseFrontmatter } from "./wiki-format";

export type { FamilyTodo } from "./todo-wiki-format";
export { TODOS_WIKI_PATH } from "./todo-wiki-format";

const TODOS_FILE = "todos.json";

type TodosFile = {
  todos: FamilyTodo[];
};

export type NewTodoInput = {
  title: string;
  owner?: string;
  dueDate?: string;
  dueHint?: string;
  notes?: string;
  url?: string;
  sourceMessageId?: string;
};

export type UpdateTodoPatch = {
  title?: string;
  owner?: string | null;
  dueDate?: string | null;
  dueHint?: string | null;
  notes?: string | null;
  url?: string | null;
  done?: boolean;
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
  if (loaded.existed) return { todos: loaded.todos, sha: loaded.sha };

  // First time: migrate any leftover local JSON into the wiki page.
  const legacy = await readJsonFile();
  const seed = legacy.todos;
  const content = seed.length
    ? composeTodoChecklistPage(seed, todayStamp())
    : emptyTodoPage(todayStamp());
  const saved = await saveWikiPageRaw({ path: TODOS_WIKI_PATH, content });
  if (seed.length) await writeJsonFile({ todos: [] });
  return { todos: seed, sha: saved.sha };
}

function buildTodo(input: NewTodoInput): FamilyTodo {
  const due = normalizeTodoDue({ dueDate: input.dueDate, dueHint: input.dueHint });
  return {
    id: randomUUID(),
    title: input.title.trim(),
    owner: normalizeTodoOwner(input.owner),
    dueDate: due.dueDate,
    dueHint: due.dueHint,
    notes: input.notes?.trim() || undefined,
    url: input.url?.trim() || undefined,
    sourceMessageId: input.sourceMessageId,
    done: false,
    createdAt: new Date().toISOString(),
  };
}

export async function listTodos(): Promise<FamilyTodo[]> {
  if (await wikiBackendEnabled()) {
    const { todos } = await ensureWikiSeeded();
    return sortTodos(todos);
  }
  const data = await readJsonFile();
  return sortTodos(data.todos);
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
