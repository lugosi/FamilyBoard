"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  DEFAULT_SHOPPING_LIST_TITLE,
  formatTodoDueLabel,
  formatTodoOwners,
  getTodoDueStatus,
  isTodoList,
  parseTodoOwners,
  sortTodos,
  todoHasOwner,
  todoListProgress,
  type FamilyTodo,
  type FamilyTodoItem,
} from "@/lib/todo-wiki-format";

type TodoFormState = {
  title: string;
  owners: string[];
  dueDate: string;
  notes: string;
  url: string;
  /** task = chore; list = named checklist (shopping, packing, …). */
  kind: "task" | "list";
  /** One line item per line when creating a list. */
  itemsText: string;
};

const EMPTY_FORM: TodoFormState = {
  title: "",
  owners: [],
  dueDate: "",
  notes: "",
  url: "",
  kind: "task",
  itemsText: "",
};

/** Checklist lists with this many items (or more) start collapsed. */
const LONG_LIST_ITEM_THRESHOLD = 4;

function parseItemsText(raw: string): string[] {
  return raw
    .split(/\n+/)
    .map((line) => line.replace(/^[-*]\s*\[[ xX]?\]\s*/, "").replace(/^[-*]\s+/, "").trim())
    .filter(Boolean);
}

const inputClass =
  "w-full rounded-lg border border-slate-700/80 bg-slate-950/80 px-2.5 py-1.5 text-sm text-white outline-none placeholder:text-slate-500 focus:border-slate-500 sm:text-base";
const btn =
  "rounded-md border border-slate-600/80 bg-slate-800/90 px-2.5 py-1 text-sm font-medium text-slate-100 hover:border-slate-500 hover:bg-slate-700 disabled:opacity-50";
const primaryBtn =
  "rounded-md bg-slate-100 px-2.5 py-1 text-sm font-semibold text-slate-900 hover:bg-white disabled:opacity-50";
const ghostBtn =
  "rounded-md px-2 py-1 text-sm font-medium text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-50";

/** Unique, case-insensitive owner names preserving first-seen casing. */
function uniqueOwnerNames(names: Iterable<string>): string[] {
  const seen = new Map<string, string>();
  for (const raw of names) {
    const clean = raw.trim();
    if (clean && !seen.has(clean.toLowerCase())) seen.set(clean.toLowerCase(), clean);
  }
  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

function OwnerMultiSelect({
  value,
  onChange,
  options,
  ariaLabel,
}: {
  value: string[];
  onChange: (next: string[]) => void;
  options: string[];
  ariaLabel: string;
}) {
  const selected = new Set(value.map((n) => n.toLowerCase()));
  const extras = value.filter(
    (name) => !options.some((o) => o.toLowerCase() === name.toLowerCase()),
  );
  const list = [...options, ...extras];

  function toggle(name: string) {
    const key = name.toLowerCase();
    if (selected.has(key)) {
      onChange(value.filter((n) => n.toLowerCase() !== key));
      return;
    }
    const canonical = options.find((o) => o.toLowerCase() === key) ?? name;
    onChange([...value, canonical]);
  }

  if (list.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-slate-700/80 bg-slate-950/50 px-3 py-2 text-sm text-slate-400">
        No household members yet — add people to wiki <code className="text-slate-300">people/members.md</code>.
      </p>
    );
  }

  return (
    <fieldset
      className="rounded-xl border border-slate-700/80 bg-slate-950/80 px-3 py-2"
      aria-label={ariaLabel}
    >
      <legend className="sr-only">{ariaLabel}</legend>
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          className={`rounded-md border px-2.5 py-1 text-sm font-medium transition-colors ${
            value.length === 0
              ? "border-sky-500/70 bg-sky-950/50 text-sky-100"
              : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500"
          }`}
          aria-pressed={value.length === 0}
          onClick={() => onChange([])}
        >
          Unassigned
        </button>
        {list.map((name) => {
          const active = selected.has(name.toLowerCase());
          return (
            <button
              key={name.toLowerCase()}
              type="button"
              className={`rounded-md border px-2.5 py-1 text-sm font-medium transition-colors ${
                active
                  ? "border-sky-500/70 bg-sky-950/50 text-sky-100"
                  : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500"
              }`}
              aria-pressed={active}
              onClick={() => toggle(name)}
            >
              {name}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function OwnerBadges({ owner }: { owner?: string }) {
  const owners = parseTodoOwners(owner);
  if (!owners.length) return null;
  return (
    <>
      {owners.map((name) => (
        <span
          key={name.toLowerCase()}
          className="rounded border border-sky-700/60 bg-sky-950/50 px-1.5 py-0.5 text-xs font-medium text-sky-200"
        >
          {name}
        </span>
      ))}
    </>
  );
}

function localTodayKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

async function todoRequest<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const ct = res.headers.get("content-type") ?? "";
  const json = ct.includes("application/json")
    ? ((await res.json()) as T & { error?: string })
    : ({ error: `Unexpected response (${res.status})` } as T & { error?: string });
  if (!res.ok) {
    throw new Error(json.error || `Request failed (${res.status})`);
  }
  return json;
}

function todoControl<T>(body: Record<string, unknown>): Promise<T> {
  return todoRequest<T>("/api/todos/control", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function TodoListView({
  wikiConfigured,
  refreshKey,
  ownerSuggestions = [],
  onTodosChanged,
  onOpenRawMarkdown,
  onBackToWiki,
}: {
  wikiConfigured: boolean;
  refreshKey: number;
  /** @deprecated Prefer GET /api/todos `assignees` (people/members.md). Kept as fallback. */
  ownerSuggestions?: string[];
  onTodosChanged?: (counts: { open: number; overdue: number }) => void;
  onOpenRawMarkdown?: () => void;
  onBackToWiki?: () => void;
}) {
  const [todos, setTodos] = useState<FamilyTodo[] | null>(null);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ownerFilter, setOwnerFilter] = useState<string>("__all__");
  const [showAdd, setShowAdd] = useState(false);
  const [showAddMore, setShowAddMore] = useState(false);
  const [addForm, setAddForm] = useState<TodoFormState>(EMPTY_FORM);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<TodoFormState>(EMPTY_FORM);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmCompleteId, setConfirmCompleteId] = useState<string | null>(null);
  const [confirmClearDone, setConfirmClearDone] = useState(false);
  const [showDone, setShowDone] = useState(true);
  const [showHelp, setShowHelp] = useState(false);
  /** Explicit expand/collapse for checklist bodies; missing → default by length. */
  const [expandedLists, setExpandedLists] = useState<Record<string, boolean>>({});
  const [draftItems, setDraftItems] = useState<Record<string, string>>({});
  const [todayKey] = useState<string>(() => localTodayKey());

  function isChecklistExpanded(todo: FamilyTodo): boolean {
    const explicit = expandedLists[todo.id];
    if (explicit !== undefined) return explicit;
    return (todo.items?.length ?? 0) < LONG_LIST_ITEM_THRESHOLD;
  }

  function toggleChecklistExpanded(todo: FamilyTodo) {
    const next = !isChecklistExpanded(todo);
    setExpandedLists((prev) => ({ ...prev, [todo.id]: next }));
  }

  const reportCounts = useCallback(
    (list: FamilyTodo[]) => {
      if (!onTodosChanged) return;
      const open = list.filter((t) => !t.done);
      const overdue = open.filter((t) => getTodoDueStatus(t, todayKey) === "overdue").length;
      onTodosChanged({ open: open.length, overdue });
    },
    [onTodosChanged, todayKey],
  );

  const loadTodos = useCallback(async () => {
    setBusy((prev) => prev ?? "load");
    setError(null);
    try {
      const json = await todoRequest<{ todos: FamilyTodo[]; assignees?: string[] }>("/api/todos");
      const sorted = sortTodos(json.todos ?? []);
      setTodos(sorted);
      setAssignees(uniqueOwnerNames(json.assignees ?? []));
      reportCounts(sorted);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load todos");
    } finally {
      setBusy((prev) => (prev === "load" ? null : prev));
    }
  }, [reportCounts]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadTodos();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadTodos, refreshKey]);

  /**
   * Household assignees from `people/members.md` (API). Fall back to the
   * deprecated wiki-page-title prop, then to names already on open todos.
   */
  const familyOwners = useMemo(() => {
    const fromMembers = uniqueOwnerNames(assignees);
    if (fromMembers.length > 0) return fromMembers;
    const fromProp = uniqueOwnerNames(ownerSuggestions);
    if (fromProp.length > 0) return fromProp;
    return uniqueOwnerNames((todos ?? []).flatMap((t) => parseTodoOwners(t.owner)));
  }, [assignees, ownerSuggestions, todos]);

  const openTodos = useMemo(() => (todos ?? []).filter((t) => !t.done), [todos]);
  const doneTodos = useMemo(() => (todos ?? []).filter((t) => t.done), [todos]);

  const filterOwners = useMemo(() => {
    const seen = new Map<string, { label: string; count: number }>();
    let unassigned = 0;
    for (const t of openTodos) {
      const owners = parseTodoOwners(t.owner);
      if (!owners.length) {
        unassigned += 1;
        continue;
      }
      for (const clean of owners) {
        const key = clean.toLowerCase();
        const prev = seen.get(key);
        seen.set(key, { label: prev?.label ?? clean, count: (prev?.count ?? 0) + 1 });
      }
    }
    const list = [...seen.entries()]
      .sort((a, b) => a[1].label.localeCompare(b[1].label))
      .map(([key, v]) => ({ key, ...v }));
    return { list, unassigned };
  }, [openTodos]);

  const activeFilter =
    ownerFilter === "__all__" ||
    (ownerFilter === "__unassigned__" && filterOwners.unassigned > 0) ||
    filterOwners.list.some((o) => o.key === ownerFilter)
      ? ownerFilter
      : "__all__";

  const visibleOpen = useMemo(() => {
    if (activeFilter === "__all__") return openTodos;
    if (activeFilter === "__unassigned__") return openTodos.filter((t) => !parseTodoOwners(t.owner).length);
    return openTodos.filter((t) => todoHasOwner(t, activeFilter));
  }, [openTodos, activeFilter]);

  const overdueCount = useMemo(
    () => openTodos.filter((t) => getTodoDueStatus(t, todayKey) === "overdue").length,
    [openTodos, todayKey],
  );

  function applyNextList(next: FamilyTodo[], message?: string) {
    const sorted = sortTodos(next);
    setTodos(sorted);
    reportCounts(sorted);
    if (message) setNotice(message);
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!addForm.title.trim() || busy) return;
    setBusy("add");
    setError(null);
    setNotice(null);
    try {
      const seedItems = parseItemsText(addForm.itemsText);
      const json = await todoControl<{ todo: FamilyTodo }>({
        action: "add",
        title: addForm.title.trim(),
        owner: formatTodoOwners(addForm.owners),
        dueDate: addForm.dueDate.trim() || undefined,
        notes: addForm.notes.trim() || undefined,
        url: addForm.kind === "list" ? undefined : addForm.url.trim() || undefined,
        kind: addForm.kind,
        items: addForm.kind === "list" ? seedItems : undefined,
      });
      applyNextList(
        [...(todos ?? []), json.todo],
        addForm.kind === "list"
          ? `Added list “${json.todo.title}”${seedItems.length ? ` with ${seedItems.length} item${seedItems.length === 1 ? "" : "s"}` : ""}.`
          : `Added “${json.todo.title}”.`,
      );
      if (addForm.kind === "list") {
        // Keep a freshly created list open so seed items / add-item are visible.
        setExpandedLists((prev) => ({ ...prev, [json.todo.id]: true }));
      }
      setAddForm(EMPTY_FORM);
      setShowAddMore(false);
      setShowAdd(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add todo");
    } finally {
      setBusy(null);
    }
  }

  async function handleToggleItem(list: FamilyTodo, item: FamilyTodoItem) {
    const busyKey = `item:${list.id}:${item.id}`;
    if (busy === busyKey || busy === "load") return;
    const previous = todos;
    const optimisticItems = (list.items ?? []).map((i) =>
      i.id === item.id
        ? {
            ...i,
            done: !i.done,
            completedAt: !i.done ? new Date().toISOString() : undefined,
          }
        : i,
    );
    setBusy(busyKey);
    setError(null);
    setNotice(null);
    applyNextList(
      (todos ?? []).map((t) =>
        t.id === list.id ? { ...t, kind: "list", items: optimisticItems } : t,
      ),
    );
    try {
      const json = await todoControl<{ list: FamilyTodo; item: FamilyTodoItem }>({
        action: item.done ? "uncomplete_item" : "complete_item",
        id: list.id,
        itemId: item.id,
      });
      applyNextList((previous ?? []).map((t) => (t.id === list.id ? json.list : t)));
    } catch (err) {
      if (previous) applyNextList(previous);
      setError(err instanceof Error ? err.message : "Could not update list item");
    } finally {
      setBusy((prev) => (prev === busyKey ? null : prev));
    }
  }

  async function handleAddItem(list: FamilyTodo) {
    const title = (draftItems[list.id] ?? "").trim();
    if (!title || busy) return;
    setBusy(`add-item:${list.id}`);
    setError(null);
    setNotice(null);
    try {
      const json = await todoControl<{ list: FamilyTodo; item: FamilyTodoItem }>({
        action: "add_item",
        id: list.id,
        title,
      });
      applyNextList(
        (todos ?? []).map((t) => (t.id === list.id ? json.list : t)),
        `Added “${json.item.title}” to “${json.list.title}”.`,
      );
      setDraftItems((prev) => ({ ...prev, [list.id]: "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add list item");
    } finally {
      setBusy(null);
    }
  }

  async function handleRemoveItem(list: FamilyTodo, item: FamilyTodoItem) {
    const busyKey = `remove-item:${list.id}:${item.id}`;
    if (busy) return;
    setBusy(busyKey);
    setError(null);
    setNotice(null);
    try {
      const json = await todoControl<{ list: FamilyTodo }>({
        action: "remove_item",
        id: list.id,
        itemId: item.id,
      });
      applyNextList((todos ?? []).map((t) => (t.id === list.id ? json.list : t)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove list item");
    } finally {
      setBusy(null);
    }
  }

  async function handleClearCheckedItems(list: FamilyTodo) {
    if (busy) return;
    setBusy(`clear-items:${list.id}`);
    setError(null);
    setNotice(null);
    try {
      const json = await todoControl<{ list: FamilyTodo; removed: number }>({
        action: "clear_checked_items",
        id: list.id,
      });
      applyNextList(
        (todos ?? []).map((t) => (t.id === list.id ? json.list : t)),
        json.removed
          ? `Cleared ${json.removed} checked item${json.removed === 1 ? "" : "s"} on “${json.list.title}”.`
          : undefined,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear checked items");
    } finally {
      setBusy(null);
    }
  }

  async function handleToggle(todo: FamilyTodo) {
    // Allow toggling while another item is saving; only block the same row.
    if (busy === `toggle:${todo.id}` || busy === "load") return;
    const previous = todos;
    const optimistic: FamilyTodo = {
      ...todo,
      done: !todo.done,
      completedAt: !todo.done ? new Date().toISOString() : undefined,
    };
    setBusy(`toggle:${todo.id}`);
    setError(null);
    setNotice(null);
    setConfirmDeleteId(null);
    setConfirmCompleteId(null);
    applyNextList(
      (todos ?? []).map((t) => (t.id === todo.id ? optimistic : t)),
    );
    try {
      const json = await todoControl<{ todo: FamilyTodo }>({
        action: todo.done ? "uncomplete" : "complete",
        id: todo.id,
      });
      applyNextList(
        (previous ?? []).map((t) => (t.id === todo.id ? json.todo : t)),
        json.todo.done ? `Completed “${json.todo.title}”.` : `Reopened “${json.todo.title}”.`,
      );
    } catch (err) {
      if (previous) applyNextList(previous);
      setError(err instanceof Error ? err.message : "Could not update todo");
    } finally {
      setBusy((prev) => (prev === `toggle:${todo.id}` ? null : prev));
    }
  }

  /** Completing an open todo needs a second confirm tap (accidental one-tap was too easy). */
  function requestComplete(todo: FamilyTodo) {
    if (todo.done) {
      void handleToggle(todo);
      return;
    }
    setConfirmDeleteId(null);
    setConfirmCompleteId(todo.id);
  }

  async function handleSaveEdit(e: React.FormEvent, id: string) {
    e.preventDefault();
    if (!editForm.title.trim() || busy) return;
    setBusy(`edit:${id}`);
    setError(null);
    setNotice(null);
    try {
      const json = await todoControl<{ todo: FamilyTodo }>({
        action: "update",
        id,
        title: editForm.title.trim(),
        owner: formatTodoOwners(editForm.owners) ?? null,
        dueDate: editForm.dueDate.trim() || null,
        notes: editForm.notes.trim() || null,
        url: editForm.url.trim() || null,
      });
      applyNextList(
        (todos ?? []).map((t) => (t.id === id ? json.todo : t)),
        `Updated “${json.todo.title}”.`,
      );
      setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save changes");
    } finally {
      setBusy(null);
    }
  }

  async function handleDelete(todo: FamilyTodo) {
    if (busy) return;
    setConfirmCompleteId(null);
    setBusy(`delete:${todo.id}`);
    setError(null);
    setNotice(null);
    try {
      await todoControl<{ ok: boolean }>({ action: "remove", id: todo.id });
      applyNextList(
        (todos ?? []).filter((t) => t.id !== todo.id),
        `Deleted “${todo.title}”.`,
      );
      setConfirmDeleteId(null);
      if (editingId === todo.id) setEditingId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete todo");
    } finally {
      setBusy(null);
    }
  }

  async function handleClearCompleted() {
    if (busy) return;
    setBusy("clear_completed");
    setError(null);
    setNotice(null);
    try {
      const json = await todoControl<{ removed: number }>({ action: "clear_completed" });
      applyNextList(
        (todos ?? []).filter((t) => !t.done),
        json.removed ? `Cleared ${json.removed} completed todo${json.removed === 1 ? "" : "s"}.` : undefined,
      );
      setConfirmClearDone(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not clear completed todos");
    } finally {
      setBusy(null);
    }
  }

  function startEditing(todo: FamilyTodo) {
    setConfirmDeleteId(null);
    setConfirmCompleteId(null);
    setEditingId(todo.id);
    setEditForm({
      title: todo.title,
      owners: parseTodoOwners(todo.owner),
      dueDate: todo.dueDate ?? "",
      notes: todo.notes ?? "",
      url: todo.url ?? "",
      kind: isTodoList(todo) ? "list" : "task",
      itemsText: "",
    });
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="sticky top-0 z-[1] border-b border-slate-800/80 bg-slate-950/75 px-3 py-1.5 backdrop-blur-md sm:px-4">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              {wikiConfigured && onBackToWiki ? (
                <button
                  type="button"
                  className="inline-flex items-center gap-1 rounded-md border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 text-xs font-medium text-slate-200 hover:bg-slate-800 md:hidden"
                  onClick={onBackToWiki}
                >
                  ← Wiki
                </button>
              ) : null}
              <p className="truncate font-mono text-[11px] text-slate-500 sm:text-xs">
                {wikiConfigured ? "todos/list.md" : "Local todo list"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              <h2 className="text-lg font-semibold tracking-tight text-white sm:text-xl">Todos</h2>
              {todos ? (
                <span className="rounded-full border border-slate-700/80 bg-slate-900/80 px-2 py-0.5 text-[11px] font-medium tabular-nums text-slate-300 sm:text-xs">
                  {openTodos.length} open
                </span>
              ) : null}
              {overdueCount > 0 ? (
                <span className="rounded-full border border-rose-700/70 bg-rose-950/60 px-2 py-0.5 text-[11px] font-medium tabular-nums text-rose-200 sm:text-xs">
                  {overdueCount} overdue
                </span>
              ) : null}
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              className={primaryBtn}
              onClick={() => {
                setShowAdd((v) => !v);
                setError(null);
                setNotice(null);
              }}
            >
              {showAdd ? "Close" : "+ Add"}
            </button>
            <button
              type="button"
              className={btn}
              disabled={Boolean(busy)}
              onClick={() => void loadTodos()}
            >
              {busy === "load" ? "Refreshing…" : "Refresh"}
            </button>
            {wikiConfigured && onOpenRawMarkdown ? (
              <button
                type="button"
                className={ghostBtn}
                disabled={Boolean(busy)}
                onClick={onOpenRawMarkdown}
                title="View or edit raw todos/list.md markdown"
              >
                Markdown
              </button>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          className="mt-0.5 flex items-center gap-1 rounded px-0.5 py-0.5 text-left text-xs text-slate-500 hover:bg-slate-800/50 hover:text-slate-300"
          aria-expanded={showHelp}
          onClick={() => setShowHelp((v) => !v)}
        >
          <svg
            aria-hidden
            viewBox="0 0 16 16"
            className={`h-3 w-3 shrink-0 transition-transform ${showHelp ? "rotate-90" : ""}`}
          >
            <path fill="currentColor" d="M6 3.5 11 8l-5 4.5V3.5Z" />
          </svg>
          <span>{showHelp ? "How checklists work" : "Tips"}</span>
        </button>
        {showHelp ? (
          <p className="mt-0.5 max-w-prose text-xs leading-snug text-slate-400">
            Chores need a Complete confirm. Checklist lists (shopping, packing) check items off in one
            tap. Long lists stay collapsed until you expand them.
          </p>
        ) : null}
      </header>

      <div className="board-scrollbar min-h-0 flex-1 overflow-y-auto px-3 py-2.5 sm:px-4 sm:py-3">
        {error ? (
          <p className="mb-2 rounded-lg border border-amber-800/60 bg-amber-950/40 px-2.5 py-1.5 text-sm text-amber-100">
            {error}
          </p>
        ) : null}
        {notice ? (
          <p className="mb-2 rounded-lg border border-emerald-900/50 bg-emerald-950/30 px-2.5 py-1.5 text-sm text-emerald-100">
            {notice}
          </p>
        ) : null}

        {showAdd ? (
          <form
            onSubmit={(e) => void handleAdd(e)}
            className="mb-3 rounded-xl border border-slate-700/80 bg-slate-900/70 p-3"
            aria-label="Add todo or list"
          >
            <div
              className="mb-3 flex flex-wrap gap-1.5"
              role="group"
              aria-label="Add as todo or checklist list"
            >
              <button
                type="button"
                className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                  addForm.kind === "task"
                    ? "border-sky-500/70 bg-sky-950/50 text-sky-100"
                    : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500"
                }`}
                aria-pressed={addForm.kind === "task"}
                onClick={() => setAddForm({ ...addForm, kind: "task" })}
              >
                Todo
              </button>
              <button
                type="button"
                className={`rounded-md border px-3 py-1.5 text-sm font-medium ${
                  addForm.kind === "list"
                    ? "border-sky-500/70 bg-sky-950/50 text-sky-100"
                    : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500"
                }`}
                aria-pressed={addForm.kind === "list"}
                onClick={() =>
                  setAddForm({
                    ...addForm,
                    kind: "list",
                    title: addForm.title.trim() || DEFAULT_SHOPPING_LIST_TITLE,
                    url: "",
                  })
                }
              >
                Checklist list
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[minmax(0,1fr)_11.5rem]">
              <input
                className={inputClass}
                placeholder={
                  addForm.kind === "list"
                    ? "List name, e.g. Shopping or Tahoe packing"
                    : "Task, e.g. Pay field trip"
                }
                value={addForm.title}
                onChange={(e) => setAddForm({ ...addForm, title: e.target.value })}
                aria-label={addForm.kind === "list" ? "List name" : "Todo title"}
                required
                autoFocus
              />
              <input
                type="date"
                className={inputClass}
                value={addForm.dueDate}
                onChange={(e) => setAddForm({ ...addForm, dueDate: e.target.value })}
                aria-label="Due date"
              />
            </div>
            <div className="mt-2.5">
              <OwnerMultiSelect
                value={addForm.owners}
                onChange={(owners) => setAddForm({ ...addForm, owners })}
                options={familyOwners}
                ariaLabel="Assignees"
              />
            </div>

            {addForm.kind === "list" ? (
              <div className="mt-2.5">
                <textarea
                  className={`${inputClass} min-h-[6.5rem] resize-y`}
                  placeholder={"Line items (one per line)\ne.g. Bananas\nButter\nRain shell"}
                  value={addForm.itemsText}
                  onChange={(e) => setAddForm({ ...addForm, itemsText: e.target.value })}
                  aria-label="List items"
                />
              </div>
            ) : (
              <div className="mt-2.5">
                <input
                  className={inputClass}
                  placeholder="Link https://… (optional)"
                  value={addForm.url}
                  onChange={(e) => setAddForm({ ...addForm, url: e.target.value })}
                  aria-label="Link URL"
                />
              </div>
            )}

            {showAddMore ? (
              <div className="mt-2.5">
                <input
                  className={inputClass}
                  placeholder="Notes (optional)"
                  value={addForm.notes}
                  onChange={(e) => setAddForm({ ...addForm, notes: e.target.value })}
                  aria-label="Notes"
                />
              </div>
            ) : null}

            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                className={ghostBtn}
                onClick={() => setShowAddMore((v) => !v)}
              >
                {showAddMore ? "Hide notes" : "+ Notes"}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  className={btn}
                  onClick={() => {
                    setShowAdd(false);
                    setAddForm(EMPTY_FORM);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className={primaryBtn}
                  disabled={Boolean(busy) || !addForm.title.trim()}
                >
                  {busy === "add"
                    ? "Adding…"
                    : addForm.kind === "list"
                      ? "Add list"
                      : "Add todo"}
                </button>
              </div>
            </div>
          </form>
        ) : null}

        {!todos ? (
          <p className="py-6 text-base text-slate-400">Loading todos…</p>
        ) : (
          <>
            {filterOwners.list.length > 0 ? (
              <div className="mb-2.5 flex flex-wrap items-center gap-1" role="group" aria-label="Filter by owner">
                <FilterChip
                  active={activeFilter === "__all__"}
                  label={`All (${openTodos.length})`}
                  onClick={() => setOwnerFilter("__all__")}
                />
                {filterOwners.list.map((o) => (
                  <FilterChip
                    key={o.key}
                    active={activeFilter === o.key}
                    label={`${o.label} (${o.count})`}
                    onClick={() => setOwnerFilter(o.key)}
                  />
                ))}
                {filterOwners.unassigned > 0 ? (
                  <FilterChip
                    active={activeFilter === "__unassigned__"}
                    label={`Unassigned (${filterOwners.unassigned})`}
                    onClick={() => setOwnerFilter("__unassigned__")}
                  />
                ) : null}
              </div>
            ) : null}

            <section aria-label="Open todos">
              {visibleOpen.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-800 bg-slate-950/35 px-3 py-5 text-center">
                  <p className="text-lg font-medium text-slate-200">
                    {openTodos.length === 0 ? "Nothing open" : "No open todos for this owner"}
                  </p>
                  <p className="mt-0.5 text-sm text-slate-400">
                    {openTodos.length === 0
                      ? "Use + Add todo above or ask the assistant to add one."
                      : "Switch back to All to see everyone's tasks."}
                  </p>
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {visibleOpen.map((todo) => {
                    const isEditing = editingId === todo.id;
                    const isConfirmingDelete = confirmDeleteId === todo.id;
                    const isConfirmingComplete = confirmCompleteId === todo.id;
                    const status = getTodoDueStatus(todo, todayKey);
                    const listExpanded = isTodoList(todo) ? isChecklistExpanded(todo) : false;
                    const listProgress = isTodoList(todo) ? todoListProgress(todo) : null;
                    return (
                      <li
                        key={todo.id}
                        className="rounded-lg border border-slate-800/90 bg-slate-900/55 px-2.5 py-2 transition-colors hover:border-slate-700/80"
                      >
                        {isEditing ? (
                          <form
                            onSubmit={(e) => void handleSaveEdit(e, todo.id)}
                            className="space-y-2.5"
                            aria-label={`Edit ${todo.title}`}
                          >
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_11.5rem]">
                              <input
                                className={inputClass}
                                value={editForm.title}
                                onChange={(e) => setEditForm({ ...editForm, title: e.target.value })}
                                aria-label="Edit title"
                                required
                                autoFocus
                              />
                              <input
                                type="date"
                                className={inputClass}
                                value={editForm.dueDate}
                                onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })}
                                aria-label="Edit due date"
                              />
                            </div>
                            <OwnerMultiSelect
                              value={editForm.owners}
                              onChange={(owners) => setEditForm({ ...editForm, owners })}
                              options={familyOwners}
                              ariaLabel="Edit assignees"
                            />
                            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                              <input
                                className={inputClass}
                                placeholder="Notes"
                                value={editForm.notes}
                                onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })}
                                aria-label="Edit notes"
                              />
                              <input
                                className={inputClass}
                                placeholder="Link https://…"
                                value={editForm.url}
                                onChange={(e) => setEditForm({ ...editForm, url: e.target.value })}
                                aria-label="Edit link URL"
                              />
                            </div>
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                className={btn}
                                onClick={() => setEditingId(null)}
                              >
                                Cancel
                              </button>
                              <button
                                type="submit"
                                className={primaryBtn}
                                disabled={Boolean(busy) || !editForm.title.trim()}
                              >
                                {busy === `edit:${todo.id}` ? "Saving…" : "Save"}
                              </button>
                            </div>
                          </form>
                        ) : isConfirmingComplete ? (
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="min-w-0 flex-1 text-base text-slate-200">
                              Mark{" "}
                              <span className="font-medium text-white">“{todo.title}”</span>{" "}
                              {isTodoList(todo) ? "list " : ""}
                              done?
                            </p>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-50"
                                disabled={busy === `toggle:${todo.id}` || busy === "load"}
                                onClick={() => void handleToggle(todo)}
                              >
                                {busy === `toggle:${todo.id}` ? "Completing…" : "Complete"}
                              </button>
                              <button
                                type="button"
                                className={ghostBtn}
                                onClick={() => setConfirmCompleteId(null)}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="space-y-1.5">
                            <div className="flex items-start gap-2">
                              <button
                                type="button"
                                role="checkbox"
                                aria-checked={false}
                                aria-label={
                                  isTodoList(todo)
                                    ? `Mark list “${todo.title}” complete`
                                    : `Mark “${todo.title}” complete`
                                }
                                disabled={busy === `toggle:${todo.id}` || busy === "load"}
                                onClick={() => requestComplete(todo)}
                                className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 border-slate-600 bg-slate-950/70 text-transparent transition-colors hover:border-emerald-400 hover:bg-emerald-950/40 disabled:opacity-50 sm:h-8 sm:w-8"
                              >
                                <CheckIcon className="h-4 w-4" />
                              </button>

                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                  {isTodoList(todo) ? (
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 rounded px-0.5 text-left hover:bg-slate-800/50"
                                      aria-expanded={listExpanded}
                                      aria-label={
                                        listExpanded
                                          ? `Collapse “${todo.title}” items`
                                          : `Expand “${todo.title}” items`
                                      }
                                      onClick={() => toggleChecklistExpanded(todo)}
                                    >
                                      <svg
                                        aria-hidden
                                        viewBox="0 0 16 16"
                                        className={`h-3 w-3 shrink-0 text-slate-400 transition-transform ${
                                          listExpanded ? "rotate-90" : ""
                                        }`}
                                      >
                                        <path fill="currentColor" d="M6 3.5 11 8l-5 4.5V3.5Z" />
                                      </svg>
                                      <span className="text-base font-medium text-white sm:text-lg">
                                        {todo.title}
                                      </span>
                                    </button>
                                  ) : todo.url ? (
                                    <a
                                      href={todo.url}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-base font-medium text-sky-200 underline decoration-sky-500/60 underline-offset-2 hover:text-white sm:text-lg"
                                    >
                                      {todo.title}
                                    </a>
                                  ) : (
                                    <span className="text-left text-base font-medium text-white sm:text-lg">
                                      {todo.title}
                                    </span>
                                  )}
                                  {listProgress ? (
                                    <button
                                      type="button"
                                      className="rounded border border-slate-700/80 bg-slate-950/70 px-1.5 py-0.5 text-xs font-medium tabular-nums text-slate-300 hover:border-slate-500 hover:text-white"
                                      aria-expanded={listExpanded}
                                      onClick={() => toggleChecklistExpanded(todo)}
                                      title={listExpanded ? "Collapse items" : "Expand items"}
                                    >
                                      {listProgress.total
                                        ? `${listProgress.done}/${listProgress.total}`
                                        : "List"}
                                    </button>
                                  ) : null}
                                  <OwnerBadges owner={todo.owner} />
                                  {todo.dueDate ? (
                                    <DueBadge status={status} label={formatTodoDueLabel(todo.dueDate, todayKey)} />
                                  ) : todo.dueHint ? (
                                    <DueBadge status="upcoming" label={todo.dueHint} />
                                  ) : null}
                                </div>
                                {todo.notes ? (
                                  <p className="mt-0.5 text-sm leading-snug text-slate-400">
                                    {todo.notes}
                                  </p>
                                ) : null}
                              </div>

                              <div className="flex shrink-0 items-center gap-0.5">
                                {isConfirmingDelete ? (
                                  <>
                                    <button
                                      type="button"
                                      className="rounded-md bg-red-600 px-2 py-1 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                                      disabled={Boolean(busy)}
                                      onClick={() => void handleDelete(todo)}
                                    >
                                      {busy === `delete:${todo.id}` ? "Deleting…" : "Delete"}
                                    </button>
                                    <button
                                      type="button"
                                      className={ghostBtn}
                                      onClick={() => setConfirmDeleteId(null)}
                                    >
                                      Cancel
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    <button
                                      type="button"
                                      className={`${ghostBtn} min-h-9 min-w-9 px-2 py-1 sm:min-h-0 sm:min-w-0`}
                                      disabled={Boolean(busy)}
                                      onClick={() => startEditing(todo)}
                                    >
                                      Edit
                                    </button>
                                    <button
                                      type="button"
                                      className="min-h-9 min-w-9 rounded-md px-2 py-1 text-sm font-medium text-slate-400 hover:bg-red-950/60 hover:text-red-200 disabled:opacity-50 sm:min-h-0 sm:min-w-0"
                                      disabled={Boolean(busy)}
                                      onClick={() => {
                                        setConfirmCompleteId(null);
                                        setConfirmDeleteId(todo.id);
                                      }}
                                    >
                                      Delete
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>

                            {isTodoList(todo) && listExpanded ? (
                              <div className="ml-0 space-y-0 border-l border-slate-800/90 pl-2 sm:ml-10 sm:pl-2">
                                {(todo.items ?? []).map((item) => {
                                  const itemBusy =
                                    busy === `item:${todo.id}:${item.id}` ||
                                    busy === `remove-item:${todo.id}:${item.id}`;
                                  return (
                                    <div
                                      key={item.id}
                                      className="flex items-center gap-1.5 rounded px-0.5 py-px hover:bg-slate-950/40"
                                    >
                                      <button
                                        type="button"
                                        role="checkbox"
                                        aria-checked={item.done}
                                        aria-label={
                                          item.done
                                            ? `Uncheck “${item.title}”`
                                            : `Check off “${item.title}”`
                                        }
                                        disabled={itemBusy || busy === "load"}
                                        onClick={() => void handleToggleItem(todo, item)}
                                        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded border-2 transition-colors disabled:opacity-50 ${
                                          item.done
                                            ? "border-emerald-600/80 bg-emerald-600/25 text-emerald-300"
                                            : "border-slate-600 bg-slate-950/70 text-transparent hover:border-emerald-400 hover:bg-emerald-950/40"
                                        }`}
                                      >
                                        <CheckIcon className="h-3 w-3" />
                                      </button>
                                      {item.url ? (
                                        <a
                                          href={item.url}
                                          target="_blank"
                                          rel="noopener noreferrer"
                                          className={`min-w-0 flex-1 text-sm underline decoration-sky-500/50 underline-offset-2 ${
                                            item.done
                                              ? "text-slate-500 line-through"
                                              : "text-sky-200 hover:text-white"
                                          }`}
                                        >
                                          {item.title}
                                        </a>
                                      ) : (
                                        <span
                                          className={`min-w-0 flex-1 text-sm ${
                                            item.done
                                              ? "text-slate-500 line-through"
                                              : "text-slate-100"
                                          }`}
                                        >
                                          {item.title}
                                        </span>
                                      )}
                                      <button
                                        type="button"
                                        className="shrink-0 rounded px-1 py-0.5 text-sm leading-none text-slate-500 hover:bg-red-950/50 hover:text-red-200 disabled:opacity-50"
                                        disabled={Boolean(busy)}
                                        onClick={() => void handleRemoveItem(todo, item)}
                                        aria-label={`Remove “${item.title}”`}
                                      >
                                        ×
                                      </button>
                                    </div>
                                  );
                                })}
                                <form
                                  className="flex flex-wrap items-center gap-1.5 pt-0.5"
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    void handleAddItem(todo);
                                  }}
                                >
                                  <input
                                    className={`${inputClass} min-w-0 flex-1 py-1 text-sm`}
                                    placeholder="Add item…"
                                    value={draftItems[todo.id] ?? ""}
                                    onChange={(e) =>
                                      setDraftItems((prev) => ({
                                        ...prev,
                                        [todo.id]: e.target.value,
                                      }))
                                    }
                                    aria-label={`Add item to ${todo.title}`}
                                  />
                                  <button
                                    type="submit"
                                    className={btn}
                                    disabled={
                                      Boolean(busy) || !(draftItems[todo.id] ?? "").trim()
                                    }
                                  >
                                    {busy === `add-item:${todo.id}` ? "Adding…" : "Add"}
                                  </button>
                                  {(todo.items ?? []).some((i) => i.done) ? (
                                    <button
                                      type="button"
                                      className={ghostBtn}
                                      disabled={Boolean(busy)}
                                      onClick={() => void handleClearCheckedItems(todo)}
                                    >
                                      {busy === `clear-items:${todo.id}`
                                        ? "Clearing…"
                                        : "Clear checked"}
                                    </button>
                                  ) : null}
                                </form>
                              </div>
                            ) : null}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {doneTodos.length > 0 ? (
              <section className="mt-4" aria-label="Completed todos">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    className="flex items-center gap-1.5 rounded-md px-1.5 py-0.5 text-sm font-semibold uppercase tracking-wider text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
                    aria-expanded={showDone}
                    onClick={() => setShowDone((v) => !v)}
                  >
                    <svg
                      aria-hidden
                      viewBox="0 0 16 16"
                      className={`h-3 w-3 transition-transform ${showDone ? "rotate-90" : ""}`}
                    >
                      <path fill="currentColor" d="M6 3.5 11 8l-5 4.5V3.5Z" />
                    </svg>
                    <span>Completed ({doneTodos.length})</span>
                  </button>

                  {confirmClearDone ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-sm text-slate-300">Delete all {doneTodos.length}?</span>
                      <button
                        type="button"
                        className="rounded-md bg-red-600 px-2.5 py-1 text-sm font-semibold text-white hover:bg-red-500 disabled:opacity-50"
                        disabled={Boolean(busy)}
                        onClick={() => void handleClearCompleted()}
                      >
                        {busy === "clear_completed" ? "Clearing…" : "Clear"}
                      </button>
                      <button
                        type="button"
                        className={ghostBtn}
                        onClick={() => setConfirmClearDone(false)}
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      className="rounded-md px-2.5 py-1 text-sm font-medium text-slate-400 hover:bg-slate-800 hover:text-red-200 disabled:opacity-50"
                      disabled={Boolean(busy)}
                      onClick={() => setConfirmClearDone(true)}
                    >
                      Clear completed
                    </button>
                  )}
                </div>

                {showDone ? (
                  <ul className="space-y-1">
                    {doneTodos.map((todo) => (
                      <li
                        key={todo.id}
                        className="flex items-center gap-2 rounded-lg border border-slate-800/60 bg-slate-950/40 px-2.5 py-1.5"
                      >
                        <button
                          type="button"
                          role="checkbox"
                          aria-checked={true}
                          aria-label={`Reopen “${todo.title}”`}
                          disabled={busy === `toggle:${todo.id}` || busy === "load"}
                          onClick={() => void handleToggle(todo)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2 border-emerald-600/80 bg-emerald-600/25 text-emerald-300 transition-colors hover:bg-emerald-600/40 disabled:opacity-50"
                          title="Reopen"
                        >
                          <CheckIcon className="h-4 w-4" />
                        </button>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="text-sm text-slate-400 line-through sm:text-base">
                              {todo.title}
                            </span>
                            {parseTodoOwners(todo.owner).map((name) => (
                              <span
                                key={name.toLowerCase()}
                                className="rounded border border-slate-800 bg-slate-900/70 px-1.5 py-0.5 text-xs text-slate-400"
                              >
                                {name}
                              </span>
                            ))}
                            {todo.dueDate ? (
                              <span className="text-xs text-slate-500">
                                {formatTodoDueLabel(todo.dueDate, todayKey)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                        <button
                          type="button"
                          className="shrink-0 rounded-md px-2 py-1 text-sm font-medium text-slate-400 hover:bg-red-950/60 hover:text-red-200 disabled:opacity-50"
                          disabled={Boolean(busy)}
                          onClick={() => void handleDelete(todo)}
                        >
                          {busy === `delete:${todo.id}` ? "Deleting…" : "Delete"}
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

function FilterChip({
  active,
  label,
  onClick,
}: {
  active: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full border px-2.5 py-0.5 text-xs font-medium transition-colors sm:text-sm ${
        active
          ? "border-sky-500/70 bg-sky-500/20 text-white"
          : "border-slate-700/80 bg-slate-900/60 text-slate-300 hover:border-slate-600 hover:text-white"
      }`}
    >
      {label}
    </button>
  );
}

function DueBadge({
  status,
  label,
}: {
  status: ReturnType<typeof getTodoDueStatus>;
  label: string;
}) {
  const tone =
    status === "overdue"
      ? "border-rose-700/70 bg-rose-950/60 text-rose-200"
      : status === "today"
        ? "border-amber-600/70 bg-amber-950/60 text-amber-200"
        : status === "soon"
          ? "border-emerald-700/60 bg-emerald-950/40 text-emerald-200"
          : "border-slate-700/70 bg-slate-900/70 text-slate-300";
  const prefix = status === "overdue" ? "Overdue · " : "Due ";
  return (
    <span className={`rounded border px-1.5 py-0.5 text-xs font-medium ${tone}`}>
      {prefix}
      {label}
    </span>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 16 16"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3.5 8.5 6.5 11.5 12.5 4.5" />
    </svg>
  );
}
