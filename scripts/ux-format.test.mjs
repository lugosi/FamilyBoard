import test from "node:test";
import assert from "node:assert/strict";
import {
  FB_UX_PREFIX,
  bucketCharCount,
  formatUxLine,
  parseUxEventPayload,
  resolveUxPlatform,
  sanitizeUxActionKey,
  sanitizeUxActor,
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

test("sanitizeUxProps drops PII-shaped keys from props (identity is on actor)", () => {
  const cleaned = sanitizeUxProps({
    email: "a@b.com",
    prompt: "secret",
    to: "ai",
    open: true,
  });
  assert.deepEqual(cleaned, { to: "ai", open: true });
});

test("sanitizeUxActor keeps allowlist email + role", () => {
  assert.deepEqual(
    sanitizeUxActor({
      email: "Teslaziggy@gmail.com",
      sub: "12345",
      role: "wall",
    }),
    { email: "teslaziggy@gmail.com", sub: "12345", role: "wall" },
  );
  assert.deepEqual(sanitizeUxActor(null), {
    email: null,
    sub: null,
    role: "anon",
  });
});

test("resolveUxPlatform prefers phone, then wall, then desktop", () => {
  assert.equal(resolveUxPlatform({ role: "wall", phoneClient: true }), "phone");
  assert.equal(resolveUxPlatform({ role: "wall", phoneClient: false }), "wall");
  assert.equal(
    resolveUxPlatform({ role: "member", phoneClient: false }),
    "desktop",
  );
});

test("parseUxEventPayload requires actor + platform", () => {
  assert.equal(parseUxEventPayload({ kind: "ux", name: "evil.hack" }), null);
  const ok = parseUxEventPayload({
    kind: "ux",
    name: "shell.tab",
    props: { from: "board", to: "ai", email: "nope@x.com" },
    actor: { email: "caro@lutin.org", sub: "abc", role: "member" },
    platform: "phone",
  });
  assert.ok(ok);
  assert.equal(ok.name, "shell.tab");
  assert.deepEqual(ok.props, { from: "board", to: "ai" });
  assert.deepEqual(ok.actor, {
    email: "caro@lutin.org",
    sub: "abc",
    role: "member",
  });
  assert.equal(ok.platform, "phone");
});

test("formatUxLine includes actor and platform", () => {
  const line = formatUxLine({
    kind: "ux",
    name: "chat.send",
    props: { chars: "1-50", attachments: false },
    actor: {
      email: "teslaziggy@gmail.com",
      sub: "wall-sub",
      role: "wall",
    },
    platform: "wall",
  });
  assert.ok(line.startsWith(`${FB_UX_PREFIX} `));
  assert.match(line, /"name":"chat.send"/);
  assert.match(line, /"email":"teslaziggy@gmail.com"/);
  assert.match(line, /"platform":"wall"/);
  assert.match(line, /"role":"wall"/);
  assert.equal(shouldLogUx("1"), true);
  assert.equal(shouldLogUx("off"), false);
});
