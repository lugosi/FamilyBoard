import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_OBS_SLOW_MS,
  FB_OBS_PREFIX,
  boardPollFlags,
  classifyObsOutcome,
  formatObsLine,
  parseBoardObsPayload,
  shouldLogObsEvent,
} from "../src/lib/obs-format.ts";

test("classifyObsOutcome marks skip/error/slow/ok", () => {
  assert.equal(classifyObsOutcome(501, 50), "skip");
  assert.equal(classifyObsOutcome(502, 10), "error");
  assert.equal(classifyObsOutcome(0, 10), "error");
  assert.equal(classifyObsOutcome(200, DEFAULT_OBS_SLOW_MS), "slow");
  assert.equal(classifyObsOutcome(200, DEFAULT_OBS_SLOW_MS - 1), "ok");
});

test("shouldLogObsEvent respects modes", () => {
  assert.equal(shouldLogObsEvent("ok", "1"), true);
  assert.equal(shouldLogObsEvent("skip", "1"), false);
  assert.equal(shouldLogObsEvent("skip", "all"), true);
  assert.equal(shouldLogObsEvent("ok", "slow"), false);
  assert.equal(shouldLogObsEvent("error", "slow"), true);
  assert.equal(shouldLogObsEvent("slow", "0"), false);
});

test("boardPollFlags and formatObsLine stay greppable", () => {
  const parts = [
    { name: "weather", ms: 40, status: 200, outcome: "ok" },
    { name: "petlibro", ms: 4000, status: 200, outcome: "slow" },
    { name: "hue.lights", ms: 12, status: 502, outcome: "error" },
  ];
  const flags = boardPollFlags(parts);
  assert.deepEqual(flags.slowNames, ["petlibro"]);
  assert.deepEqual(flags.failedNames, ["hue.lights"]);
  const line = formatObsLine({
    kind: "board.poll",
    totalMs: 4100,
    parts,
    source: "board",
  });
  assert.ok(line.startsWith(`${FB_OBS_PREFIX} `));
  assert.match(line, /"kind":"board.poll"/);
  assert.match(line, /"failed":true/);
  assert.match(line, /"slow":true/);
});

test("parseBoardObsPayload validates and clamps", () => {
  assert.equal(parseBoardObsPayload(null), null);
  assert.equal(parseBoardObsPayload({ kind: "api" }), null);
  const ok = parseBoardObsPayload({
    kind: "board.poll",
    totalMs: 12.7,
    source: "board",
    parts: [
      { name: "weather", ms: 9.2, status: 200, outcome: "ok" },
      { name: "bad" },
    ],
  });
  assert.ok(ok);
  assert.equal(ok.totalMs, 13);
  assert.equal(ok.parts.length, 1);
  assert.equal(ok.parts[0].ms, 9);
});
