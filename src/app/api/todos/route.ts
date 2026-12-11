import { NextResponse } from "next/server";
import { listTodoAssigneeNames, listTodos } from "@/lib/todos";

export async function GET() {
  try {
    const [todos, assignees] = await Promise.all([listTodos(), listTodoAssigneeNames()]);
    return NextResponse.json({ todos, assignees });
  } catch (e) {
    const message = e instanceof Error ? e.message : "todos_error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
