import test from "node:test";
import assert from "node:assert/strict";
import {
  memberPersonPathFromName,
  parsePresenceMembersMarkdown,
  PRESENCE_MEMBERS_WIKI_PATH,
  stripMarkdownFences,
} from "../src/lib/presence-members-format.ts";

const SAMPLE = `---
updated: 2026-11-23
---

# Family Members

## Template

When adding a new family member, use this template:

\`\`\`
## [Name]
- **Born**: [Date]
- **Location**: [Current location]
- **Notable Info**: [Brief description]
\`\`\`

---

*Add family members below this line*

## Hugo & Caro (Parents)

- **Hugo**: Parent (Slack: @lugosi)
- **Caro**: Parent (Slack: @Caro)

## Elliott & Rose (Kids)

- **Elliott**: Kid (Slack: @LstSalmonMan)
- **Rose**: Kid (Slack: @Rose)

## Bounty (Cat)

- **Born**: August 15, 2024 (8/15/2024)
- **Notable Info**: Family cat — see [Bounty (Cat)](people/bounty-cat.md) for care notes and devices.
`;

const LINKED_SAMPLE = `---
title: Family Members
---

## Hugo & Caroline (Parents)

- **[Hugo](hugo.md)**: Parent (Slack: @lugosi)
- **[Caroline](caroline.md)** (Caro): Parent (Slack: @Caro)

## Elliott & Rose (Kids)

- **[Elliott](elliott.md)**: Kid
- **[Rose](rose.md)**: Kid

## Bounty (Cat)

- **Born**: August 15, 2024
- **Notable Info**: Family cat — see [Bounty (Cat)](bounty-cat.md).
`;

test("PRESENCE_MEMBERS_WIKI_PATH is people/members.md", () => {
  assert.equal(PRESENCE_MEMBERS_WIKI_PATH, "people/members.md");
  assert.equal(memberPersonPathFromName("Caro"), "members/caro");
});

test("parsePresenceMembersMarkdown reads people and skips cat fields", () => {
  const people = parsePresenceMembersMarkdown(SAMPLE);
  assert.deepEqual(
    people.map((p) => p.name),
    ["Hugo", "Caro", "Elliott", "Rose"],
  );
  assert.equal(people[0].personPath, "members/hugo");
  assert.ok(!people.some((p) => /bounty|born|notable/i.test(p.name)));
});

test("parsePresenceMembersMarkdown unwraps wiki links and nickname suffixes", () => {
  const people = parsePresenceMembersMarkdown(LINKED_SAMPLE);
  assert.deepEqual(
    people.map((p) => p.name),
    ["Hugo", "Caroline", "Elliott", "Rose"],
  );
  assert.equal(people[1].personPath, "members/caroline");
  assert.deepEqual(people[1].aliases, ["Caro"]);
  assert.ok(!people.some((p) => /bounty|born|notable|\[/i.test(p.name)));
});

test("parsePresenceMembersMarkdown ignores literal Name template rows", () => {
  const people = parsePresenceMembersMarkdown(`## Family

- **Name**: …
- **Hugo**: Parent
- **[Name](name.md)**: example
`);
  assert.deepEqual(
    people.map((p) => p.name),
    ["Hugo"],
  );
  assert.ok(!people.some((p) => p.personPath === "members/name"));
});

test("stripMarkdownFences drops template examples before parse", () => {
  const raw = `\`\`\`
## [Name]
- **Born**: [Date]
- **Name**: placeholder
\`\`\`

- **Rose**: Kid
`;
  assert.equal(stripMarkdownFences(raw).includes("**Name**: placeholder"), false);
  assert.deepEqual(
    parsePresenceMembersMarkdown(raw).map((p) => p.name),
    ["Rose"],
  );
});
