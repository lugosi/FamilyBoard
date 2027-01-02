// node --test scripts/agent-todo-guard.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isTodoAddRequested,
  isTodoDeleteRequested,
  unrequestedTodoMutationError,
} from "../src/lib/agent-todo-guard.ts";

function userTurn(content) {
  return { role: "user", content };
}

function modelTurn(content) {
  return { role: "model", content };
}

test("allows add_todo when the user explicitly asks to add a todo or shopping item", () => {
  const allowed = [
    "Add pay soccer fee to the todo list for Caroline due Friday",
    "Can you put milk on our shopping list?",
    "Todo: replace porch lightbulb",
    "Ben: Todo: replace porch lightbulb",
    "Add AirPods to the wishlist",
    "Create a task for Ben to call the plumber by Dec 5",
    "Remind Caroline to sign the field trip form tomorrow",
    "Please add this to my to-dos",
    "Add batteries to our Black Friday list",
    "Put rain shell on the packing list",
    "Add stove fuel to our Tahoe packing list",
  ];
  for (const msg of allowed) {
    assert.equal(isTodoAddRequested([userTurn(msg)]), true, `expected allowed: ${msg}`);
    assert.equal(unrequestedTodoMutationError([userTurn(msg)], "add_todo"), undefined);
  }
});

test("blocks add_todo on casual conversation, questions, or topic mentions", () => {
  const blocked = [
    "I need to replace my bike tires soon",
    "We should probably call the dentist sometime",
    "Maya has a field trip next Friday",
    "What's on our todo list?",
    "Remind me, what time is soccer practice?",
    "Remind me how the Nest thermostat works",
    "I'm thinking about buying new running shoes",
    "Remember that Maya's shoe size is 3",
    "How's the house looking?",
    "Can you scan my inbox?",
  ];
  for (const msg of blocked) {
    assert.equal(isTodoAddRequested([userTurn(msg)]), false, `expected blocked: ${msg}`);
    assert.ok(
      unrequestedTodoMutationError([userTurn(msg)], "add_todo"),
      `expected error for: ${msg}`,
    );
  }
});

test("allows add_todo on short confirmation only when the assistant just offered to add a todo", () => {
  const offered = [
    userTurn("I got an email about the field trip fee due Friday."),
    modelTurn("Want me to add 'Pay field trip fee' to the todo list?"),
    userTurn("yes please"),
  ];
  assert.equal(isTodoAddRequested(offered), true);

  const withoutOffer = [
    userTurn("Should we go to the park?"),
    modelTurn("Weather looks sunny at 68°F."),
    userTurn("yes please"),
  ];
  assert.equal(isTodoAddRequested(withoutOffer), false);
});

test("allows add_todo when the user picks To-do or Todo after a reminder choice", () => {
  const offer =
    "I can put “Text Nick for the guitar” on the family todo list for tomorrow, or add it to the calendar.";
  for (const choice of ["To-do", "Todo", "to-do", "Add it to the todo list"]) {
    const thread = [
      userTurn("That won't remind me"),
      modelTurn(offer),
      userTurn(choice),
    ];
    assert.equal(isTodoAddRequested(thread), true, `expected allowed: ${choice}`);
    assert.equal(unrequestedTodoMutationError(thread, "add_todo"), undefined);
  }

  const calendarPick = [
    userTurn("That won't remind me"),
    modelTurn(offer),
    userTurn("Calendar"),
  ];
  assert.equal(isTodoAddRequested(calendarPick), false);
  assert.equal(
    isTodoAddRequested([
      userTurn("That won't remind me"),
      modelTurn(offer),
      userTurn("Add it to the calendar"),
    ]),
    false,
  );
});

test("blocks a short To-do reply and a passing reminder mention when nothing was offered", () => {
  assert.equal(isTodoAddRequested([userTurn("To-do")]), false);
  assert.equal(isTodoAddRequested([userTurn("Todo")]), false);
  assert.equal(isTodoAddRequested([userTurn("That won't remind me")]), false);
  assert.equal(
    isTodoAddRequested([
      userTurn("That won't remind me"),
      modelTurn("I saved that as an open loop."),
      userTurn("To-do"),
    ]),
    false,
  );
});

test("allows add_todo in direct continuation of a todo conversation", () => {
  const continuation = [
    userTurn("Show me the todo list"),
    modelTurn("You have 2 open todos."),
    userTurn("add pay water bill for Ben due Friday"),
  ];
  assert.equal(isTodoAddRequested(continuation), true);
});

test("delete_todo requires an explicit delete/remove request or confirmation of a delete offer", () => {
  assert.equal(isTodoDeleteRequested([userTurn("Delete the milk todo")]), true);
  assert.equal(isTodoDeleteRequested([userTurn("Remove 'Buy batteries' from the list")]), true);
  assert.equal(isTodoDeleteRequested([userTurn("Clear completed todos")]), true);

  assert.equal(isTodoDeleteRequested([userTurn("What's on our todo list?")]), false);
  assert.equal(isTodoDeleteRequested([userTurn("I finished buying milk")]), false);

  const confirmedDelete = [
    userTurn("There's a duplicate milk item"),
    modelTurn("Should I delete the duplicate todo?"),
    userTurn("yep, go ahead"),
  ];
  assert.equal(isTodoDeleteRequested(confirmedDelete), true);
});

test("does not block read or non-guarded tools", () => {
  const casual = [userTurn("How's the weather?")];
  assert.equal(unrequestedTodoMutationError(casual, "list_todos"), undefined);
  assert.equal(unrequestedTodoMutationError(casual, "complete_todo"), undefined);
});
