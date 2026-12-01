import { NextResponse } from "next/server";
import {
  addTodo,
  clearCompletedTodos,
  removeTodo,
  setTodoDone,
  updateTodo,
} from "@/lib/todos";
import { isValidDateKey } from "@/lib/todo-wiki-format";

type ControlBody = {
  action?: "add" | "complete" | "uncomplete" | "remove" | "update" | "clear_completed";
  id?: string;
  title?: string;
  owner?: string | null;
  dueDate?: string | null;
  dueHint?: string | null;
  notes?: string | null;
  url?: string | null;
  done?: boolean;
};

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
    if (body.action === "add") {
      if (!body.title?.trim()) {
        return NextResponse.json({ error: "title is required" }, { status: 400 });
      }
      const todo = await addTodo({
        title: body.title,
        owner: body.owner ?? undefined,
        dueDate: body.dueDate ?? undefined,
        dueHint: body.dueHint ?? undefined,
        notes: body.notes ?? undefined,
        url: body.url ?? undefined,
      });
      return NextResponse.json({ todo });
    }
    if (!body.id) {
      return NextResponse.json({ error: "id is required" }, { status: 400 });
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
