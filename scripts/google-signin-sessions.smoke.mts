import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  createGoogleSignInSession,
  getGoogleSignInSession,
  hashGoogleSignInToken,
  revokeGoogleSignInSession,
} from "../src/lib/google-signin-sessions";

const dir = await fs.mkdtemp(path.join(os.tmpdir(), "fb-gsi-"));
process.env.DATA_DIR = dir;

const { token, session } = await createGoogleSignInSession({
  sub: "sub-1",
  email: "caro@example.com",
  name: "Caroline",
});
assert.equal(session.email, "caro@example.com");
assert.equal(session.hash, hashGoogleSignInToken(token));
assert.equal((await getGoogleSignInSession(token))?.email, "caro@example.com");
assert.equal(await getGoogleSignInSession("not-a-real-token-value-xx"), null);

const storeRaw = await fs.readFile(
  path.join(dir, "google-signin-sessions.json"),
  "utf-8",
);
assert.equal(storeRaw.includes(token), false, "raw cookie must not be stored");

assert.equal(await revokeGoogleSignInSession(token), true);
assert.equal(await getGoogleSignInSession(token), null);

console.log("google-signin-sessions ok");
