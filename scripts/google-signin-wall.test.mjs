import test from "node:test";
import assert from "node:assert/strict";
import {
  canPersistSharedChatSessions,
  isSharedWallGoogleEmail,
  parseWallGoogleEmails,
} from "../src/lib/board-wall-google.ts";

test("wall email defaults to teslaziggy and gates shared chat sessions", () => {
  const prev = process.env.BOARD_WALL_GOOGLE_EMAIL;
  delete process.env.BOARD_WALL_GOOGLE_EMAIL;
  try {
    assert.deepEqual(parseWallGoogleEmails(), ["teslaziggy@gmail.com"]);
    assert.equal(isSharedWallGoogleEmail("TeslaZiggy@gmail.com"), true);
    assert.equal(isSharedWallGoogleEmail("caroline.hurabielle@gmail.com"), false);
    assert.equal(canPersistSharedChatSessions(null), true);
    assert.equal(canPersistSharedChatSessions("teslaziggy@gmail.com"), true);
    assert.equal(canPersistSharedChatSessions("caroline.hurabielle@gmail.com"), false);
  } finally {
    if (prev === undefined) delete process.env.BOARD_WALL_GOOGLE_EMAIL;
    else process.env.BOARD_WALL_GOOGLE_EMAIL = prev;
  }
});

test("BOARD_WALL_GOOGLE_EMAIL can list multiple wall accounts", () => {
  const prev = process.env.BOARD_WALL_GOOGLE_EMAIL;
  process.env.BOARD_WALL_GOOGLE_EMAIL = "wall@example.com, other@example.com";
  try {
    assert.deepEqual(parseWallGoogleEmails(), [
      "wall@example.com",
      "other@example.com",
    ]);
    assert.equal(canPersistSharedChatSessions("other@example.com"), true);
    assert.equal(canPersistSharedChatSessions("you@example.com"), false);
  } finally {
    if (prev === undefined) delete process.env.BOARD_WALL_GOOGLE_EMAIL;
    else process.env.BOARD_WALL_GOOGLE_EMAIL = prev;
  }
});
