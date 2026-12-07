import test from "node:test";
import assert from "node:assert/strict";
import {
  FB_UX_PREFIX,
  bucketCharCount,
  formatUxLine,
  parseUxEventPayload,
  sanitizeUxActionKey,
  sanitizeUxProps,
  shouldLogUx,
} from "../src/lib/ux-format.ts";

test("bucketCharCount never leaks text length precisely beyond buckets", () => {
  assert.equal(bucketCharCount(0), "0");
  assert.equal(bucketCharCount(12), "1-50");
  assert.equal(bucketCharCount(51), "51-200");
  assert.equal(bucketCharCount(900), "800+");
});

test("sanitizeUxActionKey strips ids", () => {
  assert.equal(sanitizeUxActionKey("hue-12"), "hue-#");
  assert.equal(sanitizeUxActionKey("catlink-clean_now"), "catlink-clean_now");
});

test("sanitizeUxProps drops PII-shaped keys", () => {
  const cleaned = sanitizeUxProps({
    email: "a@b.com",
    prompt: "secret",
    to: "ai",
    open: true,
  });
  assert.deepEqual(cleaned, { to: "ai", open: true });
});

test("parseUxEventPayload allowlists names", () => {
  assert.equal(parseUxEventPayload({ kind: "ux", name: "evil.hack" }), null);
  const ok = parseUxEventPayload({
    kind: "ux",
    name: "shell.tab",
    props: { from: "board", to: "ai", email: "nope@x.com" },
    surface: "phone",
  });
  assert.ok(ok);
  assert.equal(ok.name, "shell.tab");
  assert.deepEqual(ok.props, { from: "board", to: "ai" });
  assert.equal(ok.surface, "phone");
});

test("formatUxLine is greppable", () => {
  const line = formatUxLine({
    kind: "ux",
    name: "chat.send",
    props: { chars: "1-50", attachments: false },
  });
  assert.ok(line.startsWith(`${FB_UX_PREFIX} `));
  assert.match(line, /"name":"chat.send"/);
  assert.equal(shouldLogUx("1"), true);
  assert.equal(shouldLogUx("off"), false);
});
