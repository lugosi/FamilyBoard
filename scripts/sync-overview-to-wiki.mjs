#!/usr/bin/env node
// Publish docs/familyboard-how-it-works.md to the family wiki as familyboard/how-it-works.md.
//   WIKILM_GITHUB_TOKEN=... node scripts/sync-overview-to-wiki.mjs [--dry-run]
// Uses the same WIKILM_GITHUB_* env vars as the app. The repo copy is the source of truth.
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../docs/familyboard-how-it-works.md",
);
const WIKI_PAGE = "familyboard/how-it-works.md";
const dryRun = process.argv.includes("--dry-run");

const token = process.env.WIKILM_GITHUB_TOKEN?.trim();
if (!token && !dryRun) {
  console.error("WIKILM_GITHUB_TOKEN is required (Contents: read and write on the wiki repo).");
  process.exit(1);
}
const repoFull = process.env.WIKILM_GITHUB_REPO?.trim() || "lugosi/family-wiki";
const base = (process.env.WIKILM_GITHUB_API_BASE_URL?.trim() || "https://api.github.com").replace(/\/+$/, "");
const pathEnv = process.env.WIKILM_GITHUB_PATH;
const folder =
  pathEnv === undefined ? "wiki" : pathEnv.trim().replace(/^\/+|\/+$/g, "").replace(/^\.$/, "");
const repoPath = folder ? `${folder}/${WIKI_PAGE}` : WIKI_PAGE;
const branch = process.env.WIKILM_GITHUB_BRANCH?.trim();

const today = new Date().toISOString().slice(0, 10);
const content = (await fs.readFile(SOURCE, "utf8")).replace(/^updated:.*$/m, `updated: ${today}`);

if (dryRun) {
  console.log(`[dry-run] would write ${repoPath} to ${repoFull}${branch ? `@${branch}` : ""} (${content.length} chars)`);
  process.exit(0);
}

const url = `${base}/repos/${repoFull}/contents/${repoPath.split("/").map(encodeURIComponent).join("/")}`;
const headers = {
  Authorization: `Bearer ${token}`,
  Accept: "application/vnd.github+json",
  "X-GitHub-Api-Version": "2022-11-28",
};
const ref = branch ? `?ref=${encodeURIComponent(branch)}` : "";

const existing = await fetch(url + ref, { headers });
let sha;
if (existing.status === 200) {
  sha = (await existing.json()).sha;
} else if (existing.status !== 404) {
  console.error(`GitHub GET failed: ${existing.status} ${await existing.text()}`);
  process.exit(1);
}

const res = await fetch(url, {
  method: "PUT",
  headers: { ...headers, "Content-Type": "application/json" },
  body: JSON.stringify({
    message: `wiki: ${sha ? "update" : "add"} ${WIKI_PAGE}`,
    content: Buffer.from(content, "utf8").toString("base64"),
    ...(sha ? { sha } : {}),
    ...(branch ? { branch } : {}),
  }),
});
if (!res.ok) {
  console.error(
    `GitHub PUT failed: ${res.status} ${await res.text()}\n` +
      "A 404 usually means the token cannot see the repo or lacks Contents: read and write.",
  );
  process.exit(1);
}
console.log(`${sha ? "Updated" : "Created"} ${repoFull}:${repoPath}`);
