// node --test scripts/praised-answer-format.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { isPureAcknowledgment } from "../src/lib/agent-topic-focus.ts";
import {
  bumpFactOnRecurrence,
  formatContextFact,
  newContextFact,
} from "../src/lib/personal-context-facts.ts";
import {
  buildWorkedWellGist,
  findPraisedExchange,
  mergeWorkedWellFact,
  workedWellTopicKey,
  WORKED_WELL_MAX_CHARS,
} from "../src/lib/praised-answer-format.ts";

const isAck = (latest) => isPureAcknowledgment([{ role: "user", content: latest }]);

const kinstretch = [
  { role: "user", content: "Is there kinstretch tonight?" },
  {
    role: "model",
    content: "Yes, Kinstretch at TRIFIT LA 5:30–6:15 pm Yoga Studio, Jimmy Guerrero",
  },
  { role: "user", content: "Cool" },
];

test("Cool after Kinstretch finds the exchange and builds a Worked well gist", () => {
  const exchange = findPraisedExchange(kinstretch, isAck);
  assert.ok(exchange);
  assert.match(exchange.ask, /kinstretch/i);
  assert.match(exchange.reply, /TRIFIT/i);
  const gist = buildWorkedWellGist(exchange.ask, exchange.reply);
  assert.match(gist, /^Worked well:/);
  assert.match(gist, /kinstretch/i);
  assert.match(gist, /→/);
  assert.ok(gist.length <= WORKED_WELL_MAX_CHARS);
});

test("no exchange when Cool is alone or reply was scrubbed", () => {
  assert.equal(findPraisedExchange([{ role: "user", content: "Thanks" }], isAck), null);
  assert.equal(
    findPraisedExchange(
      [
        { role: "user", content: "What does this flyer say?" },
        {
          role: "model",
          content: "(Reply not saved: it may have included text from a photo.)",
        },
        { role: "user", content: "Thanks" },
      ],
      isAck,
    ),
    null,
  );
});

test("Slack Name: prefix is stripped for topic matching", () => {
  const exchange = findPraisedExchange(
    [
      { role: "user", content: "Caroline: Is there kinstretch tonight?" },
      { role: "model", content: "Yes — 5:30 at TRIFIT." },
      { role: "user", content: "Caroline: Thanks!" },
    ],
    isAck,
  );
  assert.ok(exchange);
  assert.doesNotMatch(exchange.ask, /^Caroline:/);
  assert.equal(
    workedWellTopicKey(buildWorkedWellGist(exchange.ask, exchange.reply)),
    workedWellTopicKey("Worked well: Is there kinstretch tonight? → Yes — 5:30 at TRIFIT."),
  );
});

test("merge adds then bumps the same topic", () => {
  const gist1 = "Worked well: Is there kinstretch tonight? → Yes, 5:30 at TRIFIT";
  const first = mergeWorkedWellFact({
    existing: [],
    gistText: gist1,
    today: "2026-12-03",
    bump: bumpFactOnRecurrence,
    create: newContextFact,
    format: formatContextFact,
  });
  assert.equal(first.action, "added");
  assert.equal(first.fact.weight, 1);
  assert.match(first.factLines, /weight: 1/);

  const gist2 =
    "Worked well: Is there kinstretch tonight? → Kinstretch at TRIFIT LA 5:30–6:15 pm";
  const second = mergeWorkedWellFact({
    existing: [first.fact],
    gistText: gist2,
    today: "2026-12-04",
    bump: bumpFactOnRecurrence,
    create: newContextFact,
    format: formatContextFact,
  });
  assert.equal(second.action, "bumped");
  assert.equal(second.fact.weight, 2);
  assert.equal(second.fact.updated, "2026-12-04");
  assert.match(second.fact.text, /TRIFIT LA/);
  assert.equal(second.factLines.split("\n").length, 1);
});

test("slack bot records praised answers on Cool without weakening the ack guard", () => {
  const bot = readFileSync(new URL("../src/lib/slack-bot.ts", import.meta.url), "utf8");
  assert.match(bot, /recordPraisedAnswerOnAck/);
  assert.match(bot, /isPureAcknowledgment/);
  const agent = readFileSync(new URL("../src/lib/agent.ts", import.meta.url), "utf8");
  assert.match(agent, /acknowledgmentTurn/);
  assert.match(agent, /omitOpenLoopsFromPersonalIndex/);
  assert.match(agent, /Worked well:/);
  const pc = readFileSync(new URL("../src/lib/personal-context.ts", import.meta.url), "utf8");
  assert.match(pc, /praised-answers/);
  assert.match(pc, /recordPraisedAnswerOnAck/);
});
