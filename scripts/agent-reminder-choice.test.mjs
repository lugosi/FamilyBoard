// node --test scripts/agent-reminder-choice.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  isReminderChoiceOffer,
  isShortCalendarChoice,
  isShortTodoChoice,
  REMINDER_CALENDAR_PROMPT,
  REMINDER_TODO_PROMPT,
  reminderChoiceQuickActions,
  withReminderChoiceChips,
} from "../src/lib/agent-reminder-choice.ts";
import { isTodoAddRequested } from "../src/lib/agent-todo-guard.ts";

const OFFER =
  "That note is saved, but it will not remind you. I can put “Text Nick for the guitar” on the family todo list for tomorrow, or add it to the calendar.";

test("detects a todo-or-calendar reminder offer, not a recap of both lists", () => {
  assert.equal(isReminderChoiceOffer(OFFER), true);
  assert.equal(
    isReminderChoiceOffer("Want me to add this to the todo list, or put it on the calendar?"),
    true,
  );
  assert.equal(isReminderChoiceOffer("You have 2 todos. The calendar is clear today."), false);
  assert.equal(isReminderChoiceOffer("Want me to add milk to the todo list?"), false);
  assert.equal(isReminderChoiceOffer("Added “Text Nick for the guitar”."), false);
});

test("short To-do / Todo / Calendar replies are recognized", () => {
  for (const msg of ["To-do", "Todo", "to-do", "to do", "the todo list", "To-do list"]) {
    assert.equal(isShortTodoChoice(msg), true, msg);
  }
  assert.equal(isShortTodoChoice("Add milk to the todo list"), false);
  assert.equal(isShortTodoChoice("yes"), false);
  assert.equal(isShortCalendarChoice("Calendar"), true);
  assert.equal(isShortCalendarChoice("the calendar"), true);
  assert.equal(isShortCalendarChoice("Add it to the calendar"), false);
});

test("reminder chips use prompts the todo guard already accepts for To-do", () => {
  const chips = reminderChoiceQuickActions();
  assert.deepEqual(
    chips.map((c) => c.label),
    ["To-do", "Calendar"],
  );
  assert.equal(chips[0]?.prompt, REMINDER_TODO_PROMPT);
  assert.equal(chips[1]?.prompt, REMINDER_CALENDAR_PROMPT);
  assert.equal(
    isTodoAddRequested([
      { role: "user", content: "That won't remind me" },
      { role: "model", content: OFFER },
      { role: "user", content: REMINDER_TODO_PROMPT },
    ]),
    true,
  );
  assert.equal(
    isTodoAddRequested([
      { role: "user", content: "That won't remind me" },
      { role: "model", content: OFFER },
      { role: "user", content: REMINDER_CALENDAR_PROMPT },
    ]),
    false,
  );
});

test("attaches To-do and Calendar chips only when the reply offers that choice", () => {
  const chips = withReminderChoiceChips(OFFER);
  assert.equal(chips?.length, 2);
  assert.equal(chips?.[0]?.label, "To-do");
  assert.equal(withReminderChoiceChips("Added it."), undefined);
  const existing = [{ id: "house", label: "Lights off", prompt: "Turn the lights off" }];
  assert.equal(withReminderChoiceChips(OFFER, existing), existing);
});
