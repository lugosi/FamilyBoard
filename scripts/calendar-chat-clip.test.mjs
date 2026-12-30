// node --test scripts/calendar-chat-clip.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  calendarEventToChatAttachment,
  isCalendarEventAttachment,
  toPacificWallClock,
} from "../src/lib/calendar-chat-clip.ts";
import { attachmentsToPrompt } from "../src/lib/tabular.ts";

test("toPacificWallClock keeps Pacific face from offset ISO", () => {
  // 2026-03-07 15:00 Pacific = 23:00 UTC
  assert.equal(toPacificWallClock("2026-03-07T23:00:00.000Z"), "2026-03-07T15:00");
});

test("calendarEventToChatAttachment includes ids and tool-ready times", () => {
  const a = calendarEventToChatAttachment({
    id: "evt123",
    summary: "Soccer practice",
    location: "Memorial Park",
    htmlLink: "https://calendar.google.com/event?eid=abc",
    sourceCalendarId: "berkeley@group.calendar.google.com",
    sourceCalendarSummary: "Berkeley",
    start: { dateTime: "2026-03-07T15:00:00-08:00" },
    end: { dateTime: "2026-03-07T16:00:00-08:00" },
    whenLabel: "Sat, Mar 7 · 3:00 – 4:00 PM",
    allDay: false,
  });
  assert.equal(a.kind, "text");
  assert.equal(a.name, "calendar/evt123");
  assert.match(a.summary, /Soccer practice/);
  assert.match(a.text, /eventId: evt123/);
  assert.match(a.text, /calendarId: berkeley@group\.calendar\.google\.com/);
  assert.match(a.text, /start: 2026-03-07T15:00 \(Pacific wall-clock\)/);
  assert.match(a.text, /Location: Memorial Park/);
  assert.match(a.text, /Link: https:\/\/calendar\.google\.com/);
  assert.equal(isCalendarEventAttachment(a), true);
  assert.match(attachmentsToPrompt([a]), /Attached calendar event/);
});

test("traveler clip labels wall-clock in the display zone", () => {
  const a = calendarEventToChatAttachment({
    id: "evt-cn",
    summary: "Call home",
    sourceCalendarId: "berkeley@group.calendar.google.com",
    sourceCalendarSummary: "Berkeley",
    start: { dateTime: "2026-12-30T07:00:00.000Z" },
    end: { dateTime: "2026-12-30T08:00:00.000Z" },
    whenLabel: "Wed, Dec 30 · 3:00 – 4:00 PM",
    allDay: false,
    timeZone: "Asia/Shanghai",
  });
  assert.match(a.text, /start: 2026-12-30T15:00 \(Asia\/Shanghai wall-clock\)/);
  assert.match(a.text, /end: 2026-12-30T16:00 \(Asia\/Shanghai wall-clock\)/);
});

test("all-day clip uses date keys", () => {
  const a = calendarEventToChatAttachment({
    id: "day1",
    summary: "Spring break",
    sourceCalendarId: "primary",
    sourceCalendarSummary: "Primary",
    start: { date: "2026-03-20" },
    end: { date: "2026-03-28" },
    whenLabel: "Mar 20 – Mar 27, 2026",
    allDay: true,
  });
  assert.match(a.text, /allDay: true/);
  assert.match(a.text, /startDate: 2026-03-20/);
  assert.match(a.text, /endDate: 2026-03-28/);
});
