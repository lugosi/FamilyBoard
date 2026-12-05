import assert from "node:assert/strict";
import test from "node:test";

/**
 * Mirrors `parseGoogleAllowlist` / `isEmailAllowlisted` in
 * `src/lib/google-signin.ts`. Empty allowlist = Sign-In disabled (safe default).
 */
function parseGoogleAllowlist(raw) {
  if (!raw?.trim()) return [];
  const seen = new Set();
  const out = [];
  for (const part of raw.split(/[,;\s]+/)) {
    const email = part.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out;
}

function isEmailAllowlisted(email, allowlist) {
  if (allowlist.length === 0) return false;
  return allowlist.includes(email.trim().toLowerCase());
}

test("empty allowlist disables Sign-In checks", () => {
  assert.deepEqual(parseGoogleAllowlist(undefined), []);
  assert.deepEqual(parseGoogleAllowlist(""), []);
  assert.deepEqual(parseGoogleAllowlist("  "), []);
  assert.equal(isEmailAllowlisted("caro@example.com", []), false);
});

test("parses comma / semicolon / whitespace emails, lowercases, dedupes", () => {
  assert.deepEqual(
    parseGoogleAllowlist(
      "Caro@Example.com, hugo@example.com; MAYA@example.com caro@example.com",
    ),
    ["caro@example.com", "hugo@example.com", "maya@example.com"],
  );
});

test("allowlist match is case-insensitive", () => {
  const list = parseGoogleAllowlist("caro@example.com");
  assert.equal(isEmailAllowlisted("Caro@Example.com", list), true);
  assert.equal(isEmailAllowlisted("other@example.com", list), false);
});

test("placeholder-style multi-family list parses to five emails", () => {
  const list = parseGoogleAllowlist(
    "you@example.com,partner@example.com,kid1@example.com,kid2@example.com,shared-wall@example.com",
  );
  assert.equal(list.length, 5);
  assert.equal(list.includes("shared-wall@example.com"), true);
});
