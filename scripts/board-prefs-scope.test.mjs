import test from "node:test";
import assert from "node:assert/strict";

/**
 * Mirrors `board-prefs-scope.ts` + default wall email from `board-wall-google.ts`
 * (Node's test runner can't resolve extensionless TS imports in the chain).
 */
const DEFAULT_WALL = "teslaziggy@gmail.com";

function parseWall(raw) {
  const source = raw?.trim() ? raw : DEFAULT_WALL;
  const out = [];
  const seen = new Set();
  for (const part of source.split(/[,;\s]+/)) {
    const email = part.trim().toLowerCase();
    if (!email || seen.has(email)) continue;
    seen.add(email);
    out.push(email);
  }
  return out.length ? out : [DEFAULT_WALL];
}

function isWall(email, wallRaw) {
  if (!email) return false;
  return parseWall(wallRaw).includes(email.trim().toLowerCase());
}

function emailToPrefsSlug(email) {
  return email
    .trim()
    .toLowerCase()
    .replace(/@/g, "_at_")
    .replace(/[^a-z0-9._-]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 80);
}

function resolveOwner(signedInEmail, wallRaw) {
  if (!signedInEmail?.trim()) return "shared";
  if (isWall(signedInEmail, wallRaw)) return "shared";
  const email = signedInEmail.trim().toLowerCase();
  return { email, slug: emailToPrefsSlug(email) };
}

test("wall and unsigned use shared prefs; other emails are personal", () => {
  assert.equal(resolveOwner(null), "shared");
  assert.equal(resolveOwner("teslaziggy@gmail.com"), "shared");
  const personal = resolveOwner("caroline.hurabielle@gmail.com");
  assert.notEqual(personal, "shared");
  assert.equal(personal.email, "caroline.hurabielle@gmail.com");
  assert.equal(
    personal.slug,
    emailToPrefsSlug("caroline.hurabielle@gmail.com"),
  );
  assert.match(personal.slug, /caroline/);
});
