// node --test scripts/strava-account-key.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  applyEmailCanonicalMigration,
  boardAccountKey,
  boardCandidateIdsForPerson,
  emailAccountKey,
  followAliases,
  parseAccountKey,
  slackAccountKey,
} from "../src/lib/strava-keys.ts";

test("parseAccountKey accepts email / board / slack", () => {
  assert.equal(parseAccountKey("email:Maya@Gmail.com"), "email:maya@gmail.com");
  assert.equal(parseAccountKey("maya@gmail.com"), "email:maya@gmail.com");
  assert.equal(parseAccountKey("board:Maya Lou"), "board:maya-lou");
  assert.equal(parseAccountKey("slack:U012ABCDEF"), "slack:U012ABCDEF");
  assert.equal(parseAccountKey(""), null);
});

test("emailAccountKey normalizes", () => {
  assert.equal(emailAccountKey(" Maya@Gmail.com "), "email:maya@gmail.com");
  assert.throws(() => emailAccountKey("not-an-email"));
});

test("boardCandidateIdsForPerson gathers local-part / title / path", () => {
  assert.deepEqual(
    boardCandidateIdsForPerson({
      email: "teslaziggy@gmail.com",
      title: "Caroline",
      peoplePath: "people/caroline.md",
    }),
    ["teslaziggy", "caroline"],
  );
});

test("applyEmailCanonicalMigration moves slack tokens onto email with alias", () => {
  const slackKey = slackAccountKey("U012ABCDEF");
  const store = {
    accounts: {
      [slackKey]: {
        accountKey: slackKey,
        displayName: "Maya",
        refresh_token: "refresh-slack",
        updatedAt: 1,
      },
    },
  };

  const result = applyEmailCanonicalMigration(store, {
    email: "maya@gmail.com",
    displayName: "Maya",
    slackUserId: "U012ABCDEF",
    boardCandidates: ["maya"],
  });

  assert.equal(result.accountKey, "email:maya@gmail.com");
  assert.equal(result.linked, true);
  assert.ok(result.migratedFrom.includes(slackKey));
  assert.equal(store.accounts["email:maya@gmail.com"]?.refresh_token, "refresh-slack");
  assert.equal(store.accounts[slackKey], undefined);
  assert.equal(store.aliases?.[slackKey], "email:maya@gmail.com");
  assert.equal(followAliases(store, slackKey), "email:maya@gmail.com");
});

test("applyEmailCanonicalMigration aliases board keys without wipe when email already linked", () => {
  const emailKey = emailAccountKey("teslaziggy@gmail.com");
  const boardKey = boardAccountKey("ziggy");
  const store = {
    accounts: {
      [emailKey]: {
        accountKey: emailKey,
        displayName: "Wall",
        refresh_token: "refresh-email",
        updatedAt: 2,
      },
      [boardKey]: {
        accountKey: boardKey,
        displayName: "Ziggy",
        refresh_token: "refresh-board-old",
        updatedAt: 1,
      },
    },
  };

  const result = applyEmailCanonicalMigration(store, {
    email: "teslaziggy@gmail.com",
    boardCandidates: boardCandidateIdsForPerson({
      email: "teslaziggy@gmail.com",
      title: "Ziggy",
    }),
  });

  assert.equal(result.accountKey, emailKey);
  assert.equal(result.linked, true);
  assert.equal(store.accounts[emailKey]?.refresh_token, "refresh-email");
  assert.equal(store.accounts[boardKey], undefined);
  assert.equal(store.aliases?.[boardKey], emailKey);
  assert.equal(followAliases(store, boardKey), emailKey);
});

test("applyEmailCanonicalMigration migrates board-only tokens", () => {
  const boardKey = boardAccountKey("ziggy");
  const store = {
    accounts: {
      [boardKey]: {
        accountKey: boardKey,
        displayName: "Ziggy",
        refresh_token: "refresh-board",
        updatedAt: 1,
      },
    },
  };

  const result = applyEmailCanonicalMigration(store, {
    email: "teslaziggy@gmail.com",
    displayName: "Wall",
    boardCandidates: ["teslaziggy", "ziggy"],
  });

  assert.equal(result.accountKey, "email:teslaziggy@gmail.com");
  assert.equal(result.linked, true);
  assert.equal(store.accounts["email:teslaziggy@gmail.com"]?.refresh_token, "refresh-board");
  assert.equal(followAliases(store, boardKey), "email:teslaziggy@gmail.com");
});
