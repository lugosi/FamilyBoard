// node --test scripts/chat-steer.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { shouldSteerInFlightChat } from "../src/lib/chat-steer.ts";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

test("steer only while a turn is in flight with a base transcript", () => {
  assert.equal(shouldSteerInFlightChat(true, true), true);
});

test("after reply lands (inFlight cleared), Cool is a new send even if busy state lags", () => {
  // finally: chatInFlightRef=false, turnBaseRef=null; busy state may still be "chat"
  assert.equal(shouldSteerInFlightChat(false, false), false);
  assert.equal(shouldSteerInFlightChat(false, true), false);
});

test("stale busy with missing turn base must not early-return (would stick Cool in the composer)", () => {
  // Old bug: if (busy === "chat") { if (!turnBaseRef.current) return; }
  assert.equal(shouldSteerInFlightChat(true, false), false);
});

test("WikiLlm uses the steer helper and sync in-flight ref", () => {
  const src = readFileSync(join(root, "src/components/WikiLlm.tsx"), "utf8");
  assert.match(src, /shouldSteerInFlightChat/);
  assert.match(src, /chatInFlightRef/);
  assert.doesNotMatch(
    src,
    /if \(busy === "chat"\) \{\s*\/\/ Mid-turn steer[\s\S]*?if \(!turnBaseRef\.current\) return;/,
  );
});
