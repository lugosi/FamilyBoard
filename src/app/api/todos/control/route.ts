import { NextResponse } from "next/server";
import {
  addItemsToList,
  addTodo,
  addTodoItem,
  clearCheckedTodoItems,
  clearCompletedTodos,
  removeTodo,
  removeTodoItem,
  setTodoDone,
  setTodoItemDone,
  updateTodo,
  updateTodoItem,
} from "@/lib/todos";
import { isValidDateKey } from "@/lib/todo-wiki-format";

type ControlBody = {
  action?:
    | "add"
    | "complete"
    | "uncomplete"
    | "remove"
    | "update"
    | "clear_completed"
    | "add_item"
    | "complete_item"
    | "uncomplete_item"
    | "update_item"
    | "remove_item"
    | "clear_checked_items"
    | "add_list_items";
  id?: string;
  itemId?: string;
  title?: string;
  listTitle?: string;
  owner?: string | null;
  dueDate?: string | null;
  dueHint?: string | null;
  notes?: string | null;
  url?: string | null;
  done?: boolean;
  kind?: "task" | "list";
  items?: Array<{ title?: string; url?: string } | string>;
};

function normalizeItemInputs(
  items: ControlBody["items"],
): Array<{ title: string; url?: string }> {
  if (!Array.isArray(items)) return [];
  return items
    .map((raw) => {
      if (typeof raw === "string") return { title: raw.trim() };
      if (raw && typeof raw === "object") {
        return {
          title: String(raw.title ?? "").trim(),
          url: raw.url?.trim() || undefined,
        };
      }
      return { title: "" };
    })
    .filter((i) => i.title);
}

export async function POST(request: Request) {
  let body: ControlBody;
  try {
    body = (await request.json()) as ControlBody;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body.action) {
    return NextResponse.json({ error: "Missing action" }, { status: 400 });
  }

  if (typeof body.dueDate === "string" && body.dueDate.trim() && !isValidDateKey(body.dueDate)) {
    return NextResponse.json(
      { error: "dueDate must be YYYY-MM-DD" },
      { status: 400 },
    );
  }

  try {
    if (body.action === "clear_completed") {
      const result = await clearCompletedTodos();
      return NextResponse.json(result);
    }
    if (body.action === "add_list_items") {
      const items = normalizeItemInputs(body.items);
      if (!items.length && body.title?.trim()) {
        items.push({ title: body.title.trim(), url: body.url ?? undefined });
      }
      if (!items.length) {
        return NextResponse.json({ error: "items are required" }, { status: 400 });
      }
      const result = await addItemsToList({
        listTitle: body.listTitle?.trim() || body.title?.trim() || "Shopping",
        items,
        owner: body.owner ?? undefined,
        dueDate: body.dueDate ?? undefined,
        dueHint: body.dueHint ?? undefined,
        notes: body.notes ?? undefined,
      });
      return NextResponse.json(result);
    }
    if (body.action === "add") {
      if (!body.title?.trim()) {
        return NextResponse.json({ error: "title is required" }, { status: 400 });
      }
      const seedItems = normalizeItemInputs(body.items);
      const todo = await addTodo({
        title: body.title,
        owner: body.owner ?? undefined,
        dueDate: body.dueDate ?? undefined,
        dueHint: body.dueHint ?? undefined,
        notes: body.notes ?? undefined,
        url: body.url ?? undefined,
        kind: body.kind === "list" || seedItems.length ? "list" : body.kind,
        items: seedItems.length ? seedItems : undefined,
      });
      return NextResponse.json({ todo });
    }
    if (!body.id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
    }
    if (body.action === "add_item") {
      if (!body.title?.trim()) {
        return NextResponse.json({ error: "title is required" }, { status: 400 });
      }
      const result = await addTodoItem(body.id, {
        title: body.title,
        url: body.url ?? undefined,
      });
      if (!result) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json(result);
    }
    if (body.action === "complete_item" || body.action === "uncomplete_item") {
      if (!body.itemId) {
        return NextResponse.json({ error: "itemId is required" }, { status: 400 });
      }
      const result = await setTodoItemDone(
        body.id,
        body.itemId,
        body.action === "complete_item",
      );
      if (!result) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json(result);
    }
    if (body.action === "update_item") {
      if (!body.itemId) {
        return NextResponse.json({ error: "itemId is required" }, { status: 400 });
      }
      const result = await updateTodoItem(body.id, body.itemId, {
        title: body.title,
        url: body.url,
        done: body.done,
      });
      if (!result) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json(result);
    }
    if (body.action === "remove_item") {
      if (!body.itemId) {
        return NextResponse.json({ error: "itemId is required" }, { status: 400 });
      }
      const result = await removeTodoItem(body.id, body.itemId);
      if (!result) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      if (!result.removed) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json(result);
    }
    if (body.action === "clear_checked_items") {
      const result = await clearCheckedTodoItems(body.id);
      if (!result) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json(result);
    }
    if (body.action === "update") {
      const todo = await updateTodo(body.id, {
        title: body.title,
        owner: body.owner,
        dueDate: body.dueDate,
        dueHint: body.dueHint,
        notes: body.notes,
        url: body.url,
        done: body.done,
        kind: body.kind,
      });
      if (!todo) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json({ todo });
    }
    if (body.action === "complete" || body.action === "uncomplete") {
      const todo = await setTodoDone(body.id, body.action === "complete");
      if (!todo) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json({ todo });
    }
    if (body.action === "remove") {
      const ok = await removeTodo(body.id);
      if (!ok) {
        return NextResponse.json({ error: "not_found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Unknown action" }, { status: 400 });
  } catch (e) {
    const message = e instanceof Error ? e.message : "todos_error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
