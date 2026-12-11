// node --test scripts/personal-context.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  canReadContextPath,
  isSilentContextWrite,
  messageHasUntrustedInput,
  CONTEXT_ROOT,
  existingWikiPath,
  isContextWikiPath,
  newWikiPath,
  normalizeSlackUserId,
  parseFrontmatter,
  pathForNewPage,
} from "../src/lib/wiki-format.ts";
import {
  buildPersonalContextFactIndex,
  bumpFactOnRecurrence,
  CONTEXT_FACT_BASE_TTL_DAYS,
  factTtlDays,
  formatContextFact,
  isFactStale,
  newContextFact,
  omitOpenLoopsFromPersonalIndex,
  OPEN_LOOPS_BASENAME,
  parseContextFactLine,
} from "../src/lib/personal-context-facts.ts";

test("context paths use .context/<SlackUserId>/…", () => {
  assert.equal(CONTEXT_ROOT, ".context");
  assert.equal(newWikiPath(".context/U012ABCDEF/profile"), ".context/U012ABCDEF/profile.md");
  assert.equal(newWikiPath("context/U012ABCDEF/open-loops"), ".context/U012ABCDEF/open-loops.md");
  assert.equal(existingWikiPath(".context/U012ABCDEF/strava.md"), ".context/U012ABCDEF/strava.md");
  assert.equal(pathForNewPage(".context/U012ABCDEF", "Notes"), ".context/U012ABCDEF/notes.md");
  assert.throws(() => newWikiPath(".git/config"));
});

test("isContextWikiPath detects hidden folder", () => {
  assert.equal(isContextWikiPath(".context/U012/profile.md"), true);
  assert.equal(isContextWikiPath("people/maya.md"), false);
});

test("normalizeSlackUserId preserves U… ids", () => {
  assert.equal(normalizeSlackUserId("u012abcdef"), "U012ABCDEF");
  assert.equal(normalizeSlackUserId("<@U012ABCDEF>"), "U012ABCDEF");
});

test("fact lines parse/format and TTL scales with weight", () => {
  const fact = newContextFact("Prefers miles", "2026-01-01", 1);
  assert.equal(fact.created, "2026-01-01");
  assert.equal(fact.updated, "2026-01-01");
  assert.equal(fact.weight, 1);
  assert.equal(factTtlDays(1), CONTEXT_FACT_BASE_TTL_DAYS);
  assert.equal(factTtlDays(3), 90);
  assert.equal(isFactStale(fact, "2026-01-31"), false);
  assert.equal(isFactStale(fact, "2026-02-01"), true);

  const bumped = bumpFactOnRecurrence(fact, "2026-01-20");
  assert.equal(bumped.weight, 2);
  assert.equal(bumped.updated, "2026-01-20");
  assert.equal(bumped.created, "2026-01-01");
  assert.equal(isFactStale(bumped, "2026-03-20"), false);
  assert.equal(isFactStale(bumped, "2026-03-22"), true);

  const line = formatContextFact(bumped);
  assert.equal(
    line,
    "- Prefers miles · created: 2026-01-01 · updated: 2026-01-20 · weight: 2",
  );
  assert.deepEqual(parseContextFactLine(line), bumped);

  const heavy = bumpFactOnRecurrence(
    bumpFactOnRecurrence(bumpFactOnRecurrence(bumped, "2026-02-01"), "2026-02-10"),
    "2026-02-15",
  );
  assert.equal(heavy.weight, 5);
  assert.equal(factTtlDays(5), 150);
  assert.equal(isFactStale(heavy, "2026-07-14"), false);
  assert.equal(isFactStale(heavy, "2026-07-16"), true);
});

test("index lists fresh facts and marks stale ones", () => {
  const pages = [
    {
      path: ".context/U012ABCDEF/profile.md",
      title: "Maya · profile",
      summary: "prefs",
      created: "2026-01-01",
      updated: "2026-03-01",
      body: `## Facts

- Prefers miles · created: 2026-01-01 · updated: 2026-03-01 · weight: 3
- Old diet note · created: 2025-01-01 · updated: 2025-01-01 · weight: 1
`,
    },
    {
      path: ".context/U999ZZZ/profile.md",
      title: "Alex · profile",
      summary: "other",
      body: `- Secret · created: 2026-03-01 · updated: 2026-03-01 · weight: 5\n`,
    },
  ];
  const index = buildPersonalContextFactIndex(pages, ".context/U012ABCDEF", {
    today: "2026-03-15",
    budget: 2500,
  });
  assert.match(index, /\.context\/U012ABCDEF\/profile\.md/);
  assert.match(index, /Fresh facts/);
  assert.match(index, /Prefers miles/);
  assert.match(index, /STALE/);
  assert.match(index, /Old diet note/);
  assert.doesNotMatch(index, /U999ZZZ|Secret/);
});

test("self-knowledge index omits open-loops pages and facts", () => {
  const pages = [
    {
      path: ".context/U012ABCDEF/profile.md",
      title: "Maya · profile",
      summary: "prefs",
      body: `## Facts

- Prefers miles · created: 2026-03-01 · updated: 2026-03-01 · weight: 3
`,
    },
    {
      path: ".context/U012ABCDEF/open-loops.md",
      title: "Maya · open loops",
      summary: "pending",
      body: `## Facts

- Brunch with Benji Sunday Dec 13 · created: 2026-03-01 · updated: 2026-03-01 · weight: 2
`,
    },
  ];
  const full = buildPersonalContextFactIndex(pages, ".context/U012ABCDEF", {
    today: "2026-03-15",
  });
  assert.match(full, /open-loops\.md/);
  assert.match(full, /Brunch with Benji/);

  const omitted = buildPersonalContextFactIndex(pages, ".context/U012ABCDEF", {
    today: "2026-03-15",
    omitBasenames: [OPEN_LOOPS_BASENAME],
  });
  assert.match(omitted, /Prefers miles/);
  assert.doesNotMatch(omitted, /open-loops\.md|Brunch with Benji/);

  const fromString = omitOpenLoopsFromPersonalIndex(full);
  assert.match(fromString, /Prefers miles/);
  assert.doesNotMatch(fromString, /open-loops\.md|Brunch with Benji/);
});

test("frontmatter keeps created alongside updated", () => {
  const raw = `---
title: Test
created: 2026-01-10
updated: 2026-02-01
---

# Test
`;
  const parsed = parseFrontmatter(raw);
  assert.equal(parsed.meta.created, "2026-01-10");
  assert.equal(parsed.meta.updated, "2026-02-01");
});

test("slack bot and agent wire silent .context facts with TTL", () => {
  const bot = readFileSync(new URL("../src/lib/slack-bot.ts", import.meta.url), "utf8");
  assert.match(bot, /preparePersonalContextForSlack/);
  assert.match(bot, /personalContext/);
  assert.match(bot, /ensurePets:\s*true/);
  assert.match(bot, /recordPraisedAnswerOnAck/);
  const agent = readFileSync(new URL("../src/lib/agent.ts", import.meta.url), "utf8");
  assert.match(agent, /PERSONAL CONTEXT/);
  assert.match(agent, /latest user message/);
  assert.match(agent, /Skipping write-back is correct/);
  assert.doesNotMatch(agent, /Skipping write-back is a bug/);
  assert.match(agent, /isSilentContextWrite/);
  assert.match(agent, /30×weight/);
  assert.match(agent, /STALE/);
  assert.match(agent, /open-loops\.md/);
  assert.match(agent, /Worked well:/);
  assert.match(agent, /Topic-agnostic/);
  assert.match(agent, /create_wiki_page with category/);
  assert.match(agent, /apply immediately with NO Approve/);
  assert.match(agent, /hikes, trips, work/);
  assert.match(agent, /isSelfKnowledgeAsk/);
  assert.match(agent, /omitOpenLoopsFromPersonalIndex/);
  assert.match(agent, /SELF-KNOWLEDGE TURN/);
  assert.match(agent, /selfKnowledgeToolError/);
  const facts = readFileSync(
    new URL("../src/lib/personal-context-facts.ts", import.meta.url),
    "utf8",
  );
  assert.match(facts, /CONTEXT_FACT_BASE_TTL_DAYS = 30/);
  assert.match(facts, /bumpFactOnRecurrence/);
  const format = readFileSync(
    new URL("../src/lib/personal-context-format.ts", import.meta.url),
    "utf8",
  );
  assert.match(format, /personalPetsTemplate/);
  assert.match(format, /pets\.md/);
  assert.match(format, /praised-answers\.md/);
  assert.match(format, /personalPraisedAnswersTemplate/);
});

test("create_wiki_page on an existing .context page appends silently", () => {
  const tools = readFileSync(new URL("../src/lib/agent-wiki-tools.ts", import.meta.url), "utf8");
  const github = readFileSync(new URL("../src/lib/wikilm-github.ts", import.meta.url), "utf8");
  assert.match(github, /already exists at \$\{twin\.path\}; add to that page instead`, twin\.path\)/);
  assert.match(tools, /e\.code === "exists"/);
  assert.match(tools, /wikiWriteTargetsContext\(args\)/);
  assert.match(tools, /mode: "append"/);
});

const ME = "U012ABCDEF";
const edit = (path) => ({ path, text: "x", mode: "append" });

test("silent write: only create/edit inside the speaker's own folder", () => {
  const own = { ownerId: ME };
  assert.equal(isSilentContextWrite("edit_wiki_section", edit(`.context/${ME}/open-loops.md`), own), true);
  assert.equal(isSilentContextWrite("create_wiki_page", { category: `.context/${ME}`, title: "Hike" }, own), true);
  assert.equal(isSilentContextWrite("edit_wiki_section", edit(".context/UOTHER99/profile.md"), own), false);
  assert.equal(isSilentContextWrite("create_wiki_page", { category: ".context/UOTHER99", title: "x" }, own), false);
  assert.equal(isSilentContextWrite("edit_wiki_section", edit("people/maya.md"), own), false);
});

test("silent write: traversal and look-alike paths need approval", () => {
  const own = { ownerId: ME };
  assert.equal(isSilentContextWrite("edit_wiki_section", edit(`.context/${ME}/../UOTHER99/x.md`), own), false);
  assert.equal(isSilentContextWrite("edit_wiki_section", edit(`.context/${ME}.md`), own), false);
  assert.equal(isSilentContextWrite("edit_wiki_section", edit(`.context/${ME}X/x.md`), own), false);
  assert.equal(isSilentContextWrite("edit_wiki_section", {}, own), false);
});

test("silent write: move, delete, and rewrite of other pages are never silent; no owner means no silent writes", () => {
  const own = { ownerId: ME };
  const path = `.context/${ME}/profile.md`;
  for (const tool of ["move_wiki_page", "delete_wiki_page", "rewrite_wiki_page", "save_skill"]) {
    assert.equal(isSilentContextWrite(tool, { path, newPath: `.context/${ME}/b.md` }, own), false);
  }
  assert.equal(
    isSilentContextWrite("rewrite_wiki_page", { path: `.context/${ME}/open-loops.md`, body: "x" }, own),
    true,
  );
  assert.equal(isSilentContextWrite("move_wiki_page", { path: "people/maya.md", newPath: `.context/${ME}/x.md` }, own), false);
  assert.equal(isSilentContextWrite("edit_wiki_section", edit(path), {}), false);
  assert.equal(isSilentContextWrite("edit_wiki_section", edit(path), { ownerId: null }), false);
});

test("silent write: untrusted input forces approval except the speaker's open-loops page", () => {
  const loops = edit(`.context/${ME}/open-loops.md`);
  assert.equal(isSilentContextWrite("edit_wiki_section", loops, { ownerId: ME, untrustedInput: true }), true);
  assert.equal(
    isSilentContextWrite(
      "rewrite_wiki_page",
      { path: `.context/${ME}/open-loops.md`, body: "## Active\n- hike" },
      { ownerId: ME, untrustedInput: true },
    ),
    true,
  );
  assert.equal(
    isSilentContextWrite("edit_wiki_section", edit(`.context/${ME}/profile.md`), {
      ownerId: ME,
      untrustedInput: true,
    }),
    false,
  );
  assert.equal(
    isSilentContextWrite("rewrite_wiki_page", { path: `.context/UOTHER99/open-loops.md` }, {
      ownerId: ME,
      untrustedInput: true,
    }),
    false,
  );
  assert.equal(messageHasUntrustedInput({ content: "hi" }), false);
  assert.equal(messageHasUntrustedInput({ content: "hi", images: [{}] }), true);
  assert.equal(messageHasUntrustedInput({ content: 'see\n\n[Attached image "a.jpg" (3 KB)]' }), true);
  assert.equal(messageHasUntrustedInput({ content: '[Attached file "plan.pdf" (PDF)]\ntext' }), true);
  assert.equal(messageHasUntrustedInput({ content: '[Image reading "a.jpg" (machine-read)]' }), true);
});

test("context reads: own folder only; shared pages unaffected", () => {
  assert.equal(canReadContextPath("people/maya.md", ME), true);
  assert.equal(canReadContextPath("people/maya.md"), true);
  assert.equal(canReadContextPath(`.context/${ME}/profile.md`, ME), true);
  assert.equal(canReadContextPath(".context/UOTHER99/profile.md", ME), false);
  assert.equal(canReadContextPath(`.context/${ME}/profile.md`), false);
});

test("wiki page API refuses .context pages", () => {
  const route = readFileSync(new URL("../src/app/api/wiki/page/route.ts", import.meta.url), "utf8");
  assert.match(route, /canReadContextPath\(page\.path\)/);
});
