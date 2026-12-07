// node --test scripts/todo-wiki-format.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  composeTodoChecklistPage,
  formatTodoDueLabel,
  formatTodoOwners,
  getTodoDueStatus,
  isTodoList,
  isValidDateKey,
  normalizeFamilyTodo,
  parseTodoChecklist,
  parseTodoOwners,
  sortTodos,
  todoHasOwner,
  todoListProgress,
} from "../src/lib/todo-wiki-format.ts";

test("round-trips checklist items with owner, dueDate, notes, and completedAt", () => {
  const todos = [
    {
      id: "a1",
      title: "Pay field trip fee",
      owner: "Caroline",
      dueDate: "2026-12-05",
      notes: "via school portal",
      done: false,
      createdAt: "2026-11-30T12:00:00.000Z",
    },
    {
      id: "b2",
      title: "Call dentist",
      owner: "Ben",
      dueDate: "2026-11-28",
      done: true,
      createdAt: "2026-11-01T12:00:00.000Z",
      completedAt: "2026-11-29T18:00:00.000Z",
    },
  ];
  const md = composeTodoChecklistPage(todos, "2026-11-30");
  assert.match(md, /Pay field trip fee · @Caroline · due 2026-12-05/);
  assert.match(md, /owner=Caroline/);
  assert.match(md, /due=2026-12-05/);
  assert.match(md, /completed=2026-11-29T18:00:00\.000Z/);

  const body = md.replace(/^---[\s\S]*?---\n/, "");
  const items = parseTodoChecklist(body);
  assert.equal(items.length, 2);
  const open = items.find((t) => t.id === "a1");
  const done = items.find((t) => t.id === "b2");
  assert.ok(open);
  assert.equal(open.title, "Pay field trip fee");
  assert.equal(open.owner, "Caroline");
  assert.equal(open.dueDate, "2026-12-05");
  assert.equal(open.dueHint, undefined);
  assert.equal(open.notes, "via school portal");
  assert.equal(open.done, false);
  assert.ok(done);
  assert.equal(done.owner, "Ben");
  assert.equal(done.dueDate, "2026-11-28");
  assert.equal(done.completedAt, "2026-11-29T18:00:00.000Z");
  assert.equal(done.done, true);

  // Second round-trip does not duplicate visible owner/due badges.
  const md2 = composeTodoChecklistPage(items, "2026-11-30");
  assert.equal(md2, md);
});

test("preserves legacy free-text dueHint when not a YYYY-MM-DD date", () => {
  const todos = [
    {
      id: "legacy1",
      title: "Return library books",
      dueHint: "Friday",
      done: false,
      createdAt: "2026-11-08T12:00:00.000Z",
    },
  ];
  const md = composeTodoChecklistPage(todos, "2026-11-08");
  assert.match(md, /Return library books · due Friday/);
  const body = md.replace(/^---[\s\S]*?---\n/, "");
  const items = parseTodoChecklist(body);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "Return library books");
  assert.equal(items[0].dueDate, undefined);
  assert.equal(items[0].dueHint, "Friday");
});

test("parses hand-edited markdown lines without HTML metadata comments", () => {
  const body = `# Todos

## Open

- [ ] Buy milk · @Ben · due 2026-12-02
- [ ] Order filter · @Caroline · due next week

## Done

- [x] Fix porch light · @Ben
`;
  const items = parseTodoChecklist(body);
  assert.equal(items.length, 3);
  assert.equal(items[0].title, "Buy milk");
  assert.equal(items[0].owner, "Ben");
  assert.equal(items[0].dueDate, "2026-12-02");
  assert.equal(items[0].done, false);

  assert.equal(items[1].title, "Order filter");
  assert.equal(items[1].owner, "Caroline");
  assert.equal(items[1].dueDate, undefined);
  assert.equal(items[1].dueHint, "next week");

  assert.equal(items[2].title, "Fix porch light");
  assert.equal(items[2].owner, "Ben");
  assert.equal(items[2].done, true);
});

test("round-trips shopping items with url as markdown link plus owner and dueDate", () => {
  const todos = [
    {
      id: "s1",
      title: "AirPods Pro",
      owner: "Ben",
      dueDate: "2026-12-10",
      url: "https://www.amazon.com/s?k=AirPods%20Pro",
      done: false,
      createdAt: "2026-11-22T12:00:00.000Z",
    },
  ];
  const md = composeTodoChecklistPage(todos, "2026-11-22");
  assert.match(
    md,
    /\[AirPods Pro\]\(https:\/\/www\.amazon\.com\/s\?k=AirPods%20Pro\) · @Ben · due 2026-12-10/,
  );
  assert.match(md, /url=https:\/\/www\.amazon\.com\/s\?k=AirPods%20Pro/);
  const body = md.replace(/^---[\s\S]*?---\n/, "");
  const items = parseTodoChecklist(body);
  assert.equal(items.length, 1);
  assert.equal(items[0].title, "AirPods Pro");
  assert.equal(items[0].owner, "Ben");
  assert.equal(items[0].dueDate, "2026-12-10");
  assert.equal(items[0].url, "https://www.amazon.com/s?k=AirPods%20Pro");
});

test("isValidDateKey validates real calendar dates", () => {
  assert.equal(isValidDateKey("2026-12-05"), true);
  assert.equal(isValidDateKey("2024-02-29"), true);
  assert.equal(isValidDateKey("2026-02-29"), false);
  assert.equal(isValidDateKey("2026-13-01"), false);
  assert.equal(isValidDateKey("Friday"), false);
  assert.equal(isValidDateKey(""), false);
});

test("sortTodos puts open earliest-due first and done newest-completed first", () => {
  const sorted = sortTodos([
    { id: "done-old", title: "Old done", done: true, createdAt: "2026-11-01T00:00:00Z", completedAt: "2026-11-02T00:00:00Z" },
    { id: "open-nodue", title: "No due", done: false, createdAt: "2026-11-30T10:00:00Z" },
    { id: "open-late", title: "Later due", done: false, dueDate: "2026-12-10", createdAt: "2026-11-29T10:00:00Z" },
    { id: "open-soon", title: "Sooner due", done: false, dueDate: "2026-12-01", createdAt: "2026-11-28T10:00:00Z" },
    { id: "done-new", title: "New done", done: true, createdAt: "2026-11-01T00:00:00Z", completedAt: "2026-11-29T00:00:00Z" },
  ]);
  assert.deepEqual(
    sorted.map((t) => t.id),
    ["open-soon", "open-late", "open-nodue", "done-new", "done-old"],
  );
});

test("getTodoDueStatus and formatTodoDueLabel classify relative dates", () => {
  const today = "2026-11-30";
  assert.equal(getTodoDueStatus({ dueDate: "2026-11-29", done: false }, today), "overdue");
  assert.equal(getTodoDueStatus({ dueDate: "2026-11-30", done: false }, today), "today");
  assert.equal(getTodoDueStatus({ dueDate: "2026-12-02", done: false }, today), "soon");
  assert.equal(getTodoDueStatus({ dueDate: "2026-12-20", done: false }, today), "upcoming");
  assert.equal(getTodoDueStatus({ dueDate: "2026-11-20", done: true }, today), "none");
  assert.equal(formatTodoDueLabel("2026-11-30", today), "Today");
  assert.equal(formatTodoDueLabel("2026-12-01", today), "Tomorrow");
  assert.equal(formatTodoDueLabel("2026-11-29", today), "Yesterday");
});

test("multi-assignee owner round-trips as comma-separated @names", () => {
  assert.deepEqual(parseTodoOwners("Hugo, Caroline"), ["Hugo", "Caroline"]);
  assert.equal(formatTodoOwners(["Hugo", "Caroline", "hugo"]), "Hugo, Caroline");
  assert.equal(todoHasOwner({ owner: "Hugo, Caroline" }, "caroline"), true);
  assert.equal(todoHasOwner({ owner: "Hugo, Caroline" }, "Rose"), false);

  const todos = [
    {
      id: "m1",
      title: "Pack lunches",
      owner: "Hugo, Caroline",
      dueDate: "2026-12-07",
      done: false,
      createdAt: "2026-12-06T12:00:00.000Z",
    },
  ];
  const md = composeTodoChecklistPage(todos, "2026-12-06");
  assert.match(md, /Pack lunches · @Hugo, @Caroline · due 2026-12-07/);
  assert.match(md, /owner=Hugo, Caroline/);
  const body = md.replace(/^---[\s\S]*?---\n/, "");
  const items = parseTodoChecklist(body);
  assert.equal(items.length, 1);
  assert.equal(items[0].owner, "Hugo, Caroline");
  assert.deepEqual(parseTodoOwners(items[0].owner), ["Hugo", "Caroline"]);
});

test("round-trips named checklist lists with nested line items", () => {
  const todos = [
    {
      id: "list1",
      title: "Shopping",
      owner: "Caroline",
      kind: "list",
      items: [
        { id: "i1", title: "Bananas", done: false },
        {
          id: "i2",
          title: "Butter",
          done: true,
          completedAt: "2026-12-07T01:00:00.000Z",
        },
        {
          id: "i3",
          title: "AirPods",
          url: "https://www.amazon.com/s?k=AirPods",
          done: false,
        },
      ],
      done: false,
      createdAt: "2026-12-06T12:00:00.000Z",
    },
    {
      id: "pack1",
      title: "Tahoe packing",
      kind: "list",
      items: [
        { id: "p1", title: "Rain shell", done: false },
        { id: "p2", title: "Stove fuel", done: false },
      ],
      done: false,
      createdAt: "2026-12-06T13:00:00.000Z",
    },
  ];
  const md = composeTodoChecklistPage(todos, "2026-12-07");
  assert.match(md, /kind=list/);
  assert.match(md, /  - \[ \] Bananas/);
  assert.match(md, /  - \[x\] Butter/);
  assert.match(md, /  - \[ \] \[AirPods\]\(https:\/\/www\.amazon\.com\/s\?k=AirPods\)/);
  assert.match(md, /  - \[ \] Rain shell/);

  const body = md.replace(/^---[\s\S]*?---\n/, "");
  const parsed = parseTodoChecklist(body);
  assert.equal(parsed.length, 2);
  const shopping = parsed.find((t) => t.id === "list1");
  const packing = parsed.find((t) => t.id === "pack1");
  assert.ok(shopping && isTodoList(shopping));
  assert.equal(shopping.kind, "list");
  assert.equal(shopping.items?.length, 3);
  assert.equal(shopping.items?.[0].title, "Bananas");
  assert.equal(shopping.items?.[1].done, true);
  assert.equal(shopping.items?.[2].url, "https://www.amazon.com/s?k=AirPods");
  assert.deepEqual(todoListProgress(shopping), { total: 3, done: 1, open: 2 });
  assert.ok(packing && isTodoList(packing));
  assert.equal(packing.items?.[1].title, "Stove fuel");

  const md2 = composeTodoChecklistPage(parsed, "2026-12-07");
  assert.equal(md2, md);
});

test("parses indented GFM children under a parent as list items", () => {
  const body = `# Todos

## Open

- [ ] PCT weekend
  - [ ] Tent
  - [x] Fuel
`;
  const items = parseTodoChecklist(body);
  assert.equal(items.length, 1);
  assert.equal(items[0].kind, "list");
  assert.equal(items[0].items?.length, 2);
  assert.equal(items[0].items?.[0].title, "Tent");
  assert.equal(items[0].items?.[1].done, true);
});

test("normalizeFamilyTodo promotes France shopping comma notes into checklist items", () => {
  const raw = {
    id: "fr1",
    title: "France shopping list",
    notes: "Fromage, Pain, Vin, Beurre, Lait",
    done: false,
    createdAt: "2026-12-06T12:00:00.000Z",
  };
  const healed = normalizeFamilyTodo(raw);
  assert.ok(isTodoList(healed));
  assert.equal(healed.kind, "list");
  assert.equal(healed.notes, undefined);
  assert.deepEqual(
    healed.items?.map((i) => i.title),
    ["Fromage", "Pain", "Vin", "Beurre", "Lait"],
  );
});

test("normalizeFamilyTodo drops notes that only repeat the title", () => {
  const raw = {
    id: "dup1",
    title: "Pay field trip",
    notes: "Pay field trip",
    done: false,
    createdAt: "2026-12-06T12:00:00.000Z",
  };
  const healed = normalizeFamilyTodo(raw);
  assert.equal(healed.notes, undefined);
  assert.equal(isTodoList(healed), false);
});

test("normalizeFamilyTodo leaves prose notes alone", () => {
  const raw = {
    id: "prose1",
    title: "Pay field trip fee",
    notes: "via school portal",
    done: false,
    createdAt: "2026-12-06T12:00:00.000Z",
  };
  assert.equal(normalizeFamilyTodo(raw), raw);
});
