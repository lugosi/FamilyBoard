// node --test scripts/wiki-format.test.mjs  (Node 22.18+ strips the .ts types natively)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  buildWikiIndex,
  composeNewPage,
  discoveryTags,
  editSection,
  existingWikiPath,
  isWikiCatalogPath,
  newWikiPath,
  extractEmailFromPage,
  findPeopleIdentityByEmail,
  findPeopleIdentityBySlack,
  findSlackUserIdForEmail,
  isPeoplePagePath,
  listPeopleIdentities,
  normalizePersonEmail,
  parseFrontmatter,
  pathForNewPage,
  searchPages,
  splitWikiSections,
  countChecklistItems,
  toggleChecklistItemInBody,
  toWikiPage,
  withChanges,
} from "../src/lib/wiki-format.ts";

const MAYA = `---
title: Maya
summary: "Maya's sizes, school, and allergies"
tags: [kids, school]
updated: 2026-10-01
owner: mom
---

# Maya

Born 2016.

## Sizes

- Shoes: 2
- Shirt: 10

## Allergies

Peanuts (EpiPen in the blue bag).

\`\`\`
## not a heading
\`\`\`

## School

Washington Elementary, room 12.
`;

test("parses frontmatter and keeps unknown keys", () => {
  const p = parseFrontmatter(MAYA);
  assert.equal(p.meta.title, "Maya");
  assert.equal(p.meta.summary, "Maya's sizes, school, and allergies");
  assert.deepEqual(p.meta.tags, ["kids", "school"]);
  assert.deepEqual(p.extra, ["owner: mom"]);
  assert.match(p.body, /^\n# Maya/);
});

test("maps Google email on a people page to slack: U…", () => {
  const page = `---
title: Caroline
slack: U012ABCDEF
email: Caroline.Hurabielle@gmail.com
---

# Caroline
`;
  assert.equal(normalizePersonEmail(" Caroline.Hurabielle@gmail.com "), "caroline.hurabielle@gmail.com");
  assert.equal(extractEmailFromPage(page), "caroline.hurabielle@gmail.com");
  assert.deepEqual(
    findSlackUserIdForEmail([{ path: "people/caroline.md", content: page }], "caroline.hurabielle@gmail.com"),
    { slackUserId: "U012ABCDEF", peoplePath: "people/caroline.md" },
  );
  assert.equal(
    findSlackUserIdForEmail([{ path: "people/caroline.md", content: page }], "other@gmail.com"),
    null,
  );
  assert.equal(isPeoplePagePath("people/caroline.md"), true);
  assert.equal(isPeoplePagePath("wiki/people/caroline.md"), true);
  assert.equal(isPeoplePagePath("notes/caroline.md"), false);
  assert.deepEqual(
    findSlackUserIdForEmail(
      [{ path: "wiki/people/caroline.md", content: page }],
      "caroline.hurabielle@gmail.com",
    ),
    { slackUserId: "U012ABCDEF", peoplePath: "wiki/people/caroline.md" },
  );
});

test("lists people identities both ways and flags incomplete dual links", () => {
  const pages = [
    {
      path: "people/caroline.md",
      content: `---
title: Caroline
slack: U012ABCDEF
email: caroline@gmail.com
---
`,
    },
    {
      path: "people/hugo.md",
      content: `---
title: Hugo
slack: U999HUGO
---
`,
    },
    {
      path: "notes/other.md",
      content: `---
title: Not a person
email: x@y.com
---
`,
    },
  ];
  const list = listPeopleIdentities(pages);
  assert.equal(list.length, 2);
  assert.deepEqual(
    findPeopleIdentityByEmail(pages, "caroline@gmail.com"),
    {
      peoplePath: "people/caroline.md",
      title: "Caroline",
      slackUserId: "U012ABCDEF",
      email: "caroline@gmail.com",
      dualLinked: true,
    },
  );
  assert.equal(findPeopleIdentityByEmail(pages, "missing@gmail.com"), null);
  assert.deepEqual(findPeopleIdentityBySlack(pages, "U999HUGO"), {
    peoplePath: "people/hugo.md",
    title: "Hugo",
    slackUserId: "U999HUGO",
    email: null,
    dualLinked: false,
  });
  // Email-only page is not dual-linked → board lookup fails until slack: is added.
  assert.equal(
    findPeopleIdentityByEmail(
      [{ path: "people/hugo.md", content: pages[1].content.replace("slack: U999HUGO\n", "email: hugo@gmail.com\n") }],
      "hugo@gmail.com",
    ),
    null,
  );
});

test("parses block-style tag lists", () => {
  const p = parseFrontmatter("---\ntags:\n  - Wi Fi\n  - house\n---\nbody");
  assert.deepEqual(p.meta.tags, ["wi-fi", "house"]);
  assert.equal(p.body, "body");
});

test("pages without frontmatter derive title and summary", () => {
  const page = toWikiPage("recipes/pancakes.md", "# Pancakes\n\nMakes **8** fluffy pancakes.\n\n- flour");
  assert.equal(page.title, "Pancakes");
  assert.equal(page.summary, "Makes 8 fluffy pancakes.");
  assert.equal(page.category, "recipes");
  assert.deepEqual(toWikiPage("pancakes.md", "").title, "Pancakes");
  assert.equal(toWikiPage("pancakes.md", "").category, "");
});

test("append to a list section keeps the list contiguous", () => {
  const { body, created } = editSection(parseFrontmatter(MAYA).body, "sizes", "- Pants: 10", "append");
  assert.equal(created, false);
  assert.match(body, /- Shirt: 10\n- Pants: 10\n\n## Allergies/);
});

test("append prose adds a paragraph before the next heading", () => {
  const { body } = editSection(parseFrontmatter(MAYA).body, "Allergies", "Mild cat allergy.", "append");
  assert.match(body, /```\n\nMild cat allergy\.\n\n## School/);
});

test("replace swaps only that section and ignores headings in code fences", () => {
  const { body, heading } = editSection(parseFrontmatter(MAYA).body, "## Allergies", "## Allergies\n\nNone known.", "replace");
  assert.equal(heading, "Allergies");
  assert.doesNotMatch(body, /Peanuts/);
  assert.doesNotMatch(body, /not a heading\n```\n\n## School[\s\S]*not a heading/);
  assert.match(body, /## Allergies\n\nNone known\.\n\n## School/);
  assert.match(body, /## Sizes\n\n- Shoes: 2/);
});

test("missing section is created at the end; fuzzy match finds unique heading", () => {
  const created = editSection("# Wifi\n\nNetwork: Home", "Guest network", "Password on the fridge", "append");
  assert.equal(created.created, true);
  assert.match(created.body, /Network: Home\n\n## Guest network\n\nPassword on the fridge\n$/);
  const fuzzy = editSection(parseFrontmatter(MAYA).body, "school", "Teacher: Ms. Park", "append");
  assert.equal(fuzzy.heading, "School");
  assert.match(fuzzy.body, /room 12\.\n\nTeacher: Ms\. Park\n$/);
});

test("append without a section goes to the end; replace requires one", () => {
  assert.match(editSection("# A\n\n- one", "", "- two", "append").body, /- one\n- two\n$/);
  assert.throws(() => editSection("# A", "", "x", "replace"));
  assert.throws(() => editSection("# A", "A", "   ", "append"));
});

test("splitWikiSections separates preamble from ## blocks; ### stays nested", () => {
  const body = parseFrontmatter(MAYA).body;
  const { preamble, sections } = splitWikiSections(body);
  assert.match(preamble, /^# Maya\n\nBorn 2016\./);
  assert.deepEqual(
    sections.map((s) => s.title),
    ["Sizes", "Allergies", "School"],
  );
  assert.match(sections[1].body, /Peanuts/);
  assert.match(sections[1].markdown, /^## Allergies\n/);
  // Fenced ## is not a section break
  assert.ok(!sections.some((s) => s.title === "not a heading"));

  const nested = splitWikiSections("# Top\n\nIntro.\n\n## Outer\n\n### Inner\n\n- item\n\n## Next\n\nok\n");
  assert.equal(nested.preamble, "# Top\n\nIntro.");
  assert.equal(nested.sections.length, 2);
  assert.equal(nested.sections[0].title, "Outer");
  assert.match(nested.sections[0].body, /### Inner/);
  assert.equal(nested.sections[1].title, "Next");
  assert.deepEqual(splitWikiSections("just prose").sections, []);
});

test("withChanges stamps updated and preserves extra frontmatter", () => {
  const out = withChanges(MAYA, { updated: "2026-11-06", meta: { tags: ["kids", "school", "health"] } });
  const p = parseFrontmatter(out);
  assert.equal(p.meta.updated, "2026-11-06");
  assert.deepEqual(p.meta.tags, ["kids", "school", "health"]);
  assert.deepEqual(p.extra, ["owner: mom"]);
  assert.equal(p.meta.summary, "Maya's sizes, school, and allergies");
});

test("composeNewPage writes the template", () => {
  const out = composeNewPage({ title: "Wi-Fi", summary: "Network: home: 5G", tags: ["House"], body: "SSID `home`", updated: "2026-11-06" });
  assert.equal(
    out,
    '---\ntitle: Wi-Fi\nsummary: "Network: home: 5G"\ntags: [house]\nupdated: 2026-11-06\n---\n\n# Wi-Fi\n\nSSID `home`\n',
  );
  assert.equal(parseFrontmatter(out).meta.summary, "Network: home: 5G");
});

test("paths: new pages are slugified, existing paths keep case, traversal is rejected", () => {
  assert.equal(pathForNewPage("People", "Grandma Rosa's Info"), "people/grandma-rosa-s-info.md");
  assert.equal(pathForNewPage(undefined, "Misc"), "notes/misc.md");
  assert.equal(newWikiPath("wiki/House/Wi Fi.md", "wiki"), "house/wi-fi.md");
  assert.equal(existingWikiPath("/wiki/Recipes/Pancakes", "wiki"), "Recipes/Pancakes.md");
  assert.throws(() => existingWikiPath("../secrets.md", "wiki"));
  assert.throws(() => existingWikiPath("a/.git/config", "wiki"));
  assert.throws(() => newWikiPath("a/b/c/d.md"));
  assert.throws(() => pathForNewPage("people", "!!!"));
  assert.equal(newWikiPath(".context/U012ABCDEF/profile"), ".context/U012ABCDEF/profile.md");
  assert.equal(pathForNewPage(".context/U012ABCDEF", "Open Loops"), ".context/U012ABCDEF/open-loops.md");
});

test("search ranks title/tag hits, matches body text, and returns snippets", () => {
  const pages = [
    toWikiPage("people/maya.md", MAYA, "s1"),
    toWikiPage("house/wifi.md", "# Wi-Fi\n\nGuest password is on the fridge.", "s2"),
    toWikiPage("recipes/pb-cookies.md", "# Cookies\n\nContains peanuts.", "s3"),
  ];
  const r = searchPages(pages, "What are Maya's allergies?");
  assert.equal(r[0].path, "people/maya.md");
  assert.match(r[0].snippet, /Allergies|Peanuts/);
  const pw = searchPages(pages, "wifi password");
  assert.equal(pw[0].path, "house/wifi.md");
  assert.equal(pw[0].snippet, "Guest password is on the fridge.");
  assert.deepEqual(searchPages(pages, "peanuts", { category: "recipes" }).map((x) => x.path), ["recipes/pb-cookies.md"]);
  assert.deepEqual(searchPages(pages, "the and"), []);
});

test("search uses whole tokens and soft path tags; skips INDEX.md", () => {
  const pages = [
    toWikiPage(
      "people/members.md",
      "---\nupdated: 2026-11-23\n---\n\n# Family Members\n\n- **Caro**: Parent\n- **Hugo**: Parent\n",
      "s1",
    ),
    toWikiPage(
      "recipes/the-best-macaroni-and-cheese.md",
      "---\ntitle: The Best Macaroni and Cheese\nsummary: Macaroni recipe\ntags: [pasta]\n---\n\n# Macaroni\n\nCheese.\n",
      "s2",
    ),
    toWikiPage(
      "familyboard/how-it-works.md",
      "---\ntitle: How FamilyBoard works\nsummary: Tour of the assistant\n---\n\n# How FamilyBoard works\n\nFamily wiki overview.\n",
      "s3",
    ),
    toWikiPage("INDEX.md", "# Index\n\n- [Family Members](people/members.md)\n", "s4"),
    toWikiPage("notes/thin.md", "# Thin Note\n\nOnly a path and title help discovery.\n", "s5"),
  ];
  assert.equal(searchPages(pages, "caro")[0]?.path, "people/members.md");
  assert.ok(!searchPages(pages, "caro").some((x) => x.path.includes("macaroni")));
  assert.equal(searchPages(pages, "family members")[0]?.path, "people/members.md");
  assert.ok(!searchPages(pages, "family members").some((x) => x.path === "INDEX.md"));
  assert.equal(searchPages(pages, "thin note")[0]?.path, "notes/thin.md");
  assert.deepEqual(discoveryTags({ path: "notes/thin.md", title: "Thin Note", tags: [] }), [
    "notes",
    "thin",
    "note",
  ]);
  assert.equal(isWikiCatalogPath("INDEX.md"), true);
  assert.equal(isWikiCatalogPath("people/members.md"), false);
});

test("index lists pages, prioritizes folders, and truncates with a pointer to search", () => {
  const metas = Array.from({ length: 50 }, (_, i) => ({
    path: `notes/page-${String(i).padStart(2, "0")}.md`,
    title: `Page ${i}`,
    summary: "x".repeat(40),
    tags: ["a"],
    category: "notes",
    size: 10,
  }));
  const full = buildWikiIndex(metas.slice(0, 2));
  assert.equal(full.split("\n").length, 2);
  assert.match(full, /^- notes\/page-00\.md — Page 0: x+ \[a\]$/m);
  const cut = buildWikiIndex(metas, 500);
  assert.ok(cut.length <= 500);
  assert.match(cut, /more page\(s\); use search_wiki/);
  assert.ok(cut.split("\n").length < metas.length);
  assert.equal(buildWikiIndex([]), "(the wiki has no pages yet)");

  const mixed = [
    {
      path: "recipes/long.md",
      title: "Long Recipe",
      summary: "y".repeat(80),
      tags: ["food"],
      category: "recipes",
      size: 10,
    },
    {
      path: "people/members.md",
      title: "Family Members",
      summary: "Directory of people",
      tags: ["people"],
      category: "people",
      size: 10,
    },
    {
      path: "INDEX.md",
      title: "Index",
      summary: "Catalog",
      tags: [],
      category: "",
      size: 10,
    },
  ];
  const packed = buildWikiIndex(mixed, 120);
  assert.match(packed, /people\/members\.md/);
  assert.doesNotMatch(packed, /INDEX\.md/);
  // Tight budget still keeps the higher-priority people page before dropping recipes.
  assert.ok(packed.indexOf("people/members.md") < packed.indexOf("recipes/long.md") || !packed.includes("recipes/long.md"));
});

test("countChecklistItems and toggleChecklistItemInBody handle shopping lists", () => {
  const body = `# Black Friday

## Electronics
- [ ] Headphones
- [x] Batteries
- not a task
\`\`\`
- [ ] inside fence
\`\`\`
- [ ] USB-C hub
`;
  assert.equal(countChecklistItems(body), 3);
  const checked = toggleChecklistItemInBody(body, 0, true);
  assert.match(checked, /^- \[x\] Headphones$/m);
  const reopened = toggleChecklistItemInBody(checked, 1, false);
  assert.match(reopened, /^- \[ \] Batteries$/m);
  assert.equal(toggleChecklistItemInBody(body, 99), null);
});
