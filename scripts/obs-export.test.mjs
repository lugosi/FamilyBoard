import test from "node:test";
import assert from "node:assert/strict";
import {
  exportContainsRawEmail,
  hashUxActorId,
  scrubObsText,
  scrubPropsForExport,
  scrubUxActorForExport,
} from "../src/lib/obs-export-format.ts";

test("hashUxActorId is stable and short", () => {
  const a = hashUxActorId("teslaziggy@gmail.com", null);
  const b = hashUxActorId("Teslaziggy@gmail.com", "ignored-when-email");
  assert.equal(a, b);
  assert.equal(a?.length, 12);
  assert.equal(hashUxActorId(null, null), null);
  assert.notEqual(hashUxActorId("a@b.com", null), hashUxActorId("c@d.com", null));
});

test("scrubUxActorForExport drops email and sub", () => {
  const scrubbed = scrubUxActorForExport({
    email: "teslaziggy@gmail.com",
    sub: "12345",
    role: "wall",
  });
  assert.deepEqual(Object.keys(scrubbed).sort(), ["actorHash", "role"]);
  assert.equal(scrubbed.role, "wall");
  assert.ok(scrubbed.actorHash);
  assert.equal(exportContainsRawEmail(scrubbed), false);
});

test("scrubObsText redacts emails and tokens", () => {
  assert.equal(
    scrubObsText("fail for alice@example.com Bearer ya29.abcTOKEN"),
    "fail for [email] Bearer [token]",
  );
  assert.equal(
    scrubObsText("timeout contacting pet@home.local"),
    "timeout contacting [email]",
  );
});

test("scrubPropsForExport strips PII-shaped keys and emails in values", () => {
  const cleaned = scrubPropsForExport({
    email: "a@b.com",
    prompt: "secret",
    to: "ai",
    open: true,
    note: "ping carol@example.com",
  });
  assert.deepEqual(cleaned, { to: "ai", open: true, note: "ping [email]" });
  assert.equal(exportContainsRawEmail(cleaned), false);
});
