// Pure wiki page logic (no I/O, no imports) so it can be unit-tested with plain Node.

export type WikiCategory = { id: string; label: string; hint: string };

export const WIKI_CATEGORIES: WikiCategory[] = [
  {
    id: "people",
    label: "People",
    hint: "family members, friends, contacts: birthdays, sizes, allergies, preferences",
  },
  {
    id: "house",
    label: "House",
    hint: "home and appliances: Wi-Fi, utilities, maintenance, warranties, where things are",
  },
  { id: "recipes", label: "Recipes", hint: "family recipes and meal ideas" },
  {
    id: "school",
    label: "School",
    hint: "schools, teachers, class schedules, activities, portals",
  },
  {
    id: "health",
    label: "Health",
    hint: "doctors, dentists, medications, insurance, vaccinations",
  },
  {
    id: "travel",
    label: "Travel",
    hint: "trips, packing lists, documents, loyalty numbers",
  },
  { id: "notes", label: "Notes", hint: "anything that fits nowhere else" },
  {
    id: "todos",
    label: "Todos",
    hint: "family tasks with owner and due date (added only when asked)",
  },
  {
    id: "skills",
    label: "Skills",
    hint: "saved how-tos the assistant reruns, e.g. turning a schedule spreadsheet into calendar events",
  },
];

export const DEFAULT_WIKI_CATEGORY = "notes";
export const SKILLS_FOLDER = "skills";

export function isSkillPath(path: string): boolean {
  return path.toLowerCase().startsWith(`${SKILLS_FOLDER}/`);
}

/** Human browse index at the wiki root — not a knowledge page for the assistant. */
export function isWikiCatalogPath(path: string): boolean {
  const p = path.replace(/^\/+/, "").toLowerCase();
  return p === "index.md" || p.endsWith("/index.md");
}

const MAX_PATH_DEPTH = 3;

export type WikiFrontmatter = {
  title?: string;
  summary?: string;
  tags?: string[];
  /** First-created date (YYYY-MM-DD); used on `.context` pages. */
  created?: string;
  updated?: string;
  /**
   * Slack user id (U…) on people pages — folder name under `.context/<U…>/`,
   * and Scheduled-check / morning-brief DMs.
   */
  slack?: string;
  /**
   * Google Sign-In email on people pages (aliases: `google:`, `google_email:`).
   * Together with `slack:`, this is the join key for Slack ↔ board personal memory.
   */
  email?: string;
};

/** One family person page as the Slack ↔ Google join row (no second store). */
export type PeopleIdentity = {
  peoplePath: string;
  title: string;
  slackUserId: string | null;
  email: string | null;
  /** Both `slack: U…` and `email:` present — board Sign-In reuses Slack `.context`. */
  dualLinked: boolean;
};

export type ParsedPage = {
  meta: WikiFrontmatter;
  /** Frontmatter lines with keys we don't manage, preserved verbatim. */
  extra: string[];
  body: string;
};

export type WikiPageMeta = {
  /** Path relative to the wiki root, e.g. "people/maya.md". */
  path: string;
  title: string;
  summary: string;
  tags: string[];
  created?: string;
  updated?: string;
  /** First folder under the wiki root ("" for top-level pages). */
  category: string;
  sha?: string;
  size: number;
};

export type WikiPage = WikiPageMeta & {
  /** Full file text including frontmatter. */
  content: string;
  /** Markdown after the frontmatter. */
  body: string;
  headings: string[];
};

export class WikiPathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WikiPathError";
  }
}

// ---------- frontmatter ----------

const FRONTMATTER_RE = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;

function unquote(value: string): string {
  const v = value.trim();
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    try {
      return JSON.parse(v) as string;
    } catch {
      return v.slice(1, -1);
    }
  }
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'");
  }
  return v;
}

function parseInlineList(value: string): string[] {
  const v = value.trim().replace(/^\[/, "").replace(/\]$/, "");
  return v
    .split(",")
    .map((t) => unquote(t))
    .filter(Boolean);
}

export function normalizeTags(tags: readonly string[] | undefined): string[] {
  const out: string[] = [];
  for (const raw of tags ?? []) {
    const t = raw
      .toLowerCase()
      .replace(/[[\]{},#"']/g, "")
      .trim()
      .replace(/\s+/g, "-");
    if (t && !out.includes(t)) out.push(t);
  }
  return out.slice(0, 12);
}

export function parseFrontmatter(raw: string): ParsedPage {
  const m = raw.match(FRONTMATTER_RE);
  if (!m) return { meta: {}, extra: [], body: raw };
  const meta: WikiFrontmatter = {};
  const extra: string[] = [];
  let listKey: "tags" | null = null;
  for (const line of m[1].split(/\r?\n/)) {
    const item = line.match(/^\s+-\s+(.*)$/) ?? line.match(/^-\s+(.*)$/);
    if (item && listKey === "tags") {
      meta.tags = [...(meta.tags ?? []), unquote(item[1])];
      continue;
    }
    const kv = line.match(/^([A-Za-z_][\w-]*):[ \t]*(.*)$/);
    if (!kv) {
      listKey = null;
      if (line.trim()) extra.push(line);
      continue;
    }
    const key = kv[1].toLowerCase();
    const value = kv[2];
    listKey = null;
    if (key === "title" || key === "summary" || key === "updated" || key === "created") {
      meta[key] = unquote(value);
    } else if (key === "tags") {
      meta.tags = value.trim() ? parseInlineList(value) : [];
      if (!value.trim()) listKey = "tags";
    } else if (key === "slack" || key === "slack_user_id" || key === "slack_id") {
      const id = normalizeSlackUserId(unquote(value));
      if (id) meta.slack = id;
    } else if (key === "email" || key === "google" || key === "google_email") {
      const email = normalizePersonEmail(unquote(value));
      if (email) meta.email = email;
    } else {
      extra.push(line);
    }
  }
  if (meta.tags) meta.tags = normalizeTags(meta.tags);
  return { meta, extra, body: raw.slice(m[0].length) };
}

/** Normalize a Slack member id (U…). */
export function normalizeSlackUserId(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const id = raw.trim().toUpperCase().replace(/^<@/, "").replace(/>$/, "");
  return /^U[A-Z0-9]+$/.test(id) ? id : null;
}

/** Lowercase email for people-page ↔ Google Sign-In matching. */
export function normalizePersonEmail(raw: string | undefined | null): string | null {
  if (!raw) return null;
  const email = raw.trim().toLowerCase().replace(/^mailto:/i, "");
  // Keep matching conservative — Sign-In emails are always real addresses.
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/**
 * Prefer frontmatter `email:` / `google:` / `google_email:`;
 * fall back to a body line like `Email: name@example.com`.
 */
export function extractEmailFromPage(content: string): string | null {
  const parsed = parseFrontmatter(content);
  if (parsed.meta.email) return parsed.meta.email;
  const bodyHit = parsed.body.match(
    /(?:^|\n)\s*(?:e-?mail|google(?:\s*email)?)\s*[:：]\s*<?([^\s<>]+@[^\s<>]+)>?/i,
  );
  return normalizePersonEmail(bodyHit?.[1] ?? null);
}

/** True when the label is missing or is just a Slack member id. */
export function slackTargetNameNeedsLookup(name: string, userId: string): boolean {
  const wikiName = name.trim();
  const compact = wikiName.toUpperCase();
  const id = userId.trim().toUpperCase();
  return (
    !wikiName ||
    compact === id ||
    /^[UW][A-Z0-9]+$/.test(compact) ||
    /^SLACK\s+[UW][A-Z0-9]/.test(compact)
  );
}

/**
 * Prefer a real wiki name. When the label is only a Slack id, use the Slack
 * display name from users.info.
 */
export function displayNameForSlackTarget(
  name: string,
  userId: string,
  slackName: string | undefined,
): string {
  const wikiName = name.trim();
  const resolved = slackName?.trim() || "";
  if (!slackTargetNameNeedsLookup(wikiName, userId)) return wikiName;
  return resolved || wikiName || userId;
}

/**
 * Prefer frontmatter `slack:` / `slack_user_id:` / `slack_id:`;
 * fall back to a body line like `Slack: U…` / `Slack ID: U…`.
 */
export function extractSlackUserIdFromPage(content: string): string | null {
  const parsed = parseFrontmatter(content);
  if (parsed.meta.slack) return parsed.meta.slack;
  const bodyHit = parsed.body.match(
    /(?:^|\n)\s*(?:slack(?:\s*id)?|slack_user_id)\s*[:：]\s*<?@?(U[A-Z0-9]+)>?/i,
  );
  return normalizeSlackUserId(bodyHit?.[1] ?? null);
}

function peoplePageTitle(path: string, content: string): string {
  const title = parseFrontmatter(content).meta.title?.trim();
  if (title) return title;
  const base = path.split("/").pop()?.replace(/\.md$/i, "") ?? path;
  return base.replace(/[-_]+/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

/**
 * True for a family person page under `people/` (also tolerates a mistaken
 * `wiki/people/…` path when `WIKILM_GITHUB_PATH` is empty / mis-set).
 */
export function isPeoplePagePath(path: string): boolean {
  const normalized = path.trim().replace(/^\/+/, "").toLowerCase();
  return (
    normalized.startsWith("people/") ||
    /(^|\/)people\/[^/]+\.md$/.test(normalized)
  );
}

/**
 * Every `people/*.md` page that has at least a Slack id or a Google email.
 * Dual-linked rows (`dualLinked`) are ready for Slack ↔ board `.context` reuse.
 */
export function listPeopleIdentities(
  pages: readonly { path: string; content: string }[],
): PeopleIdentity[] {
  const out: PeopleIdentity[] = [];
  for (const page of pages) {
    if (!isPeoplePagePath(page.path)) continue;
    const slackUserId = extractSlackUserIdFromPage(page.content);
    const email = extractEmailFromPage(page.content);
    if (!slackUserId && !email) continue;
    out.push({
      peoplePath: page.path,
      title: peoplePageTitle(page.path, page.content),
      slackUserId,
      email,
      dualLinked: Boolean(slackUserId && email),
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

/** Slack → people page (+ email when present). */
export function findPeopleIdentityBySlack(
  pages: readonly { path: string; content: string }[],
  slackUserId: string,
): PeopleIdentity | null {
  const want = normalizeSlackUserId(slackUserId);
  if (!want) return null;
  return listPeopleIdentities(pages).find((p) => p.slackUserId === want) ?? null;
}

/** Google Sign-In email → people page; requires dual link for board `.context`. */
export function findPeopleIdentityByEmail(
  pages: readonly { path: string; content: string }[],
  email: string,
): PeopleIdentity | null {
  const want = normalizePersonEmail(email);
  if (!want) return null;
  const hit = listPeopleIdentities(pages).find((p) => p.email === want) ?? null;
  if (!hit?.dualLinked) return null;
  return hit;
}

/**
 * Resolve a Google Sign-In email to the Slack user id on a matching people page.
 * Requires both `email:` (or body Email:) and `slack: U…` on the same page.
 */
export function findSlackUserIdForEmail(
  pages: readonly { path: string; content: string }[],
  email: string,
): { slackUserId: string; peoplePath: string } | null {
  const hit = findPeopleIdentityByEmail(pages, email);
  if (!hit?.slackUserId) return null;
  return { slackUserId: hit.slackUserId, peoplePath: hit.peoplePath };
}

function yamlScalar(value: string): string {
  const v = value.replace(/\s+/g, " ").trim();
  return /^[\s'"&*!|>%@`\-?[\]{}#,]|[:#]\s|[:#]$|[[\]{}",]/.test(v)
    ? JSON.stringify(v)
    : v;
}

export function renderFrontmatter(meta: WikiFrontmatter, extra: string[] = []): string {
  const lines: string[] = [];
  if (meta.title?.trim()) lines.push(`title: ${yamlScalar(meta.title)}`);
  if (meta.summary?.trim()) lines.push(`summary: ${yamlScalar(meta.summary)}`);
  const tags = normalizeTags(meta.tags);
  if (tags.length) lines.push(`tags: [${tags.join(", ")}]`);
  if (meta.created?.trim()) lines.push(`created: ${meta.created.trim()}`);
  if (meta.updated?.trim()) lines.push(`updated: ${meta.updated.trim()}`);
  const slack = normalizeSlackUserId(meta.slack);
  if (slack) lines.push(`slack: ${slack}`);
  const email = normalizePersonEmail(meta.email);
  if (email) lines.push(`email: ${email}`);
  lines.push(...extra);
  return lines.length ? `---\n${lines.join("\n")}\n---\n` : "";
}

function normalizeNewlines(s: string): string {
  return s.replace(/\r\n?/g, "\n");
}

export function renderPage(parsed: ParsedPage): string {
  const body = normalizeNewlines(parsed.body).replace(/^\n+/, "").trimEnd();
  const fm = renderFrontmatter(parsed.meta, parsed.extra);
  return `${fm}${fm && body ? "\n" : ""}${body}\n`;
}

/** Template for a page created by the assistant or the "New page" form. */
export function composeNewPage(input: {
  title: string;
  summary?: string;
  tags?: string[];
  body?: string;
  updated: string;
}): string {
  const title = input.title.replace(/\s+/g, " ").trim();
  let body = normalizeNewlines(input.body ?? "").trim();
  if (!/^#\s/.test(body)) body = `# ${title}\n\n${body}`.trim();
  return renderPage({
    meta: {
      title,
      summary: input.summary?.trim() || undefined,
      tags: input.tags,
      updated: input.updated,
    },
    extra: [],
    body,
  });
}

/** Template for a saved skill: a reusable procedure the assistant follows next time. */
export function composeSkillPage(input: {
  name: string;
  whenToUse: string;
  inputs?: string;
  steps: readonly string[];
  notes?: string;
  tags?: string[];
  updated: string;
}): string {
  const name = input.name.replace(/\s+/g, " ").trim();
  const steps = input.steps
    .map((step) => normalizeNewlines(step).trim().replace(/^(\d+[.)]|[-*+])\s+/, ""))
    .filter(Boolean);
  if (!name) throw new Error("A skill name is required");
  if (!steps.length) throw new Error("A skill needs at least one step");
  const whenToUse = normalizeNewlines(input.whenToUse).trim();
  const sections = [
    `# ${name}`,
    `## When to use\n\n${whenToUse}`,
    input.inputs?.trim() ? `## Inputs\n\n${normalizeNewlines(input.inputs).trim()}` : "",
    `## Steps\n\n${steps.map((step, i) => `${i + 1}. ${step.replace(/\n/g, "\n   ")}`).join("\n")}`,
    input.notes?.trim() ? `## Notes\n\n${normalizeNewlines(input.notes).trim()}` : "",
  ].filter(Boolean);
  return renderPage({
    meta: {
      title: name,
      summary: whenToUse.split("\n")[0].slice(0, 200),
      tags: ["skill", ...(input.tags ?? [])],
      updated: input.updated,
    },
    extra: [],
    body: sections.join("\n\n"),
  });
}

/** Re-render a page with a new body and/or metadata, stamping `updated`. */
export function withChanges(
  content: string,
  changes: { body?: string; meta?: WikiFrontmatter; updated: string },
): string {
  const parsed = parseFrontmatter(content);
  const meta: WikiFrontmatter = { ...parsed.meta };
  for (const [k, v] of Object.entries(changes.meta ?? {})) {
    if (v !== undefined) (meta as Record<string, unknown>)[k] = v;
  }
  meta.updated = changes.updated;
  return renderPage({
    meta,
    extra: parsed.extra,
    body: changes.body ?? parsed.body,
  });
}

// ---------- headings, titles, summaries ----------

type Heading = { level: number; text: string; line: number };

function listHeadings(lines: string[]): Heading[] {
  const out: Heading[] = [];
  let fence: string | null = null;
  lines.forEach((line, i) => {
    const f = line.match(/^\s*(```|~~~)/);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1] === fence) fence = null;
      return;
    }
    if (fence) return;
    const h = line.match(/^(#{1,6})\s+(.+?)\s*#*\s*$/);
    if (h) out.push({ level: h[1].length, text: h[2].trim(), line: i });
  });
  return out;
}

/** A ## / ### / … section: heading plus body until the next same-or-higher heading. */
export type WikiSectionSlice = {
  level: number;
  title: string;
  /** Full markdown for this section, including the heading line. */
  markdown: string;
  /** Body under the heading (no heading line). */
  body: string;
};

/**
 * Split a page body into leading prose (before the first ##) and collapsible
 * ## sections. Nested ### headings stay inside their parent ##. Level-1 titles
 * remain in the preamble (the UI usually strips a duplicate H1 already).
 * Fenced code is ignored for heading detection.
 */
const CHECKLIST_LINE_RE = /^(\s*)- \[([ xX])\](.*)$/;

/** Count GFM task-list items in a markdown body (fenced code ignored). */
export function countChecklistItems(markdown: string): number {
  let count = 0;
  let fence: string | null = null;
  for (const line of normalizeNewlines(markdown).split("\n")) {
    const f = line.match(/^\s*(```|~~~)/);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    if (CHECKLIST_LINE_RE.test(line)) count += 1;
  }
  return count;
}

/**
 * Toggle the Nth GFM task-list item (0-based) in a markdown body.
 * Returns null when the index is out of range.
 */
export function toggleChecklistItemInBody(
  markdown: string,
  index: number,
  checked?: boolean,
): string | null {
  if (!Number.isInteger(index) || index < 0) return null;
  const lines = normalizeNewlines(markdown).split("\n");
  let seen = 0;
  let fence: string | null = null;
  let changed = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const f = line.match(/^\s*(```|~~~)/);
    if (f) {
      if (!fence) fence = f[1];
      else if (f[1] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const m = line.match(CHECKLIST_LINE_RE);
    if (!m) continue;
    if (seen === index) {
      const currentlyDone = m[2].toLowerCase() === "x";
      const nextDone = checked === undefined ? !currentlyDone : Boolean(checked);
      if (currentlyDone !== nextDone) {
        lines[i] = `${m[1]}- [${nextDone ? "x" : " "}]${m[3]}`;
        changed = true;
      }
      return changed ? lines.join("\n") : markdown;
    }
    seen += 1;
  }
  return null;
}

export function splitWikiSections(body: string): {
  preamble: string;
  sections: WikiSectionSlice[];
} {
  const lines = normalizeNewlines(body).replace(/\n+$/, "").split("\n");
  if (!lines.length || (lines.length === 1 && !lines[0])) {
    return { preamble: "", sections: [] };
  }
  // Only ## — deeper headings stay nested in the section body.
  const headings = listHeadings(lines).filter((h) => h.level === 2);
  if (!headings.length) {
    return { preamble: `${lines.join("\n").replace(/^\n+/, "")}\n`.trimEnd(), sections: [] };
  }
  const preamble = lines
    .slice(0, headings[0].line)
    .join("\n")
    .replace(/^\n+/, "")
    .replace(/\n+$/, "")
    .trimEnd();
  const sections: WikiSectionSlice[] = headings.map((h, i) => {
    const end = i + 1 < headings.length ? headings[i + 1].line : lines.length;
    const slice = lines.slice(h.line, end);
    while (slice.length && !slice[slice.length - 1].trim()) slice.pop();
    const markdown = `${slice.join("\n")}\n`;
    const bodyLines = slice.slice(1);
    while (bodyLines.length && !bodyLines[0].trim()) bodyLines.shift();
    while (bodyLines.length && !bodyLines[bodyLines.length - 1].trim()) bodyLines.pop();
    return {
      level: h.level,
      title: stripInlineMarkdown(h.text),
      markdown,
      body: bodyLines.join("\n"),
    };
  });
  return { preamble, sections };
}

function stripInlineMarkdown(s: string): string {
  return s
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[*_`~]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function normalizeHeading(s: string): string {
  return stripInlineMarkdown(s)
    .replace(/^#+\s*/, "")
    .replace(/[:.\s]+$/, "")
    .toLowerCase();
}

export function titleFromPath(path: string): string {
  const base = path.split("/").pop() ?? path;
  const words = base.replace(/\.md$/i, "").replace(/[-_]+/g, " ").trim();
  return words ? words[0].toUpperCase() + words.slice(1) : "Untitled";
}

export function deriveSummary(body: string, max = 140): string {
  let fence = false;
  for (const raw of normalizeNewlines(body).split("\n")) {
    const line = raw.trim();
    if (/^(```|~~~)/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence || !line) continue;
    if (/^(#|\||>|---|\*\*\*|<)/.test(line)) continue;
    const text = stripInlineMarkdown(line.replace(/^([-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, ""));
    if (!text) continue;
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20))}…`;
  }
  return "";
}

export function categoryOf(path: string): string {
  const segs = path.split("/");
  return segs.length > 1 ? segs[0] : "";
}

export function toWikiPage(path: string, content: string, sha?: string): WikiPage {
  const parsed = parseFrontmatter(content);
  const lines = normalizeNewlines(parsed.body).split("\n");
  const headings = listHeadings(lines);
  const h1 = headings.find((h) => h.level === 1);
  return {
    path,
    title:
      parsed.meta.title?.trim() ||
      (h1 ? stripInlineMarkdown(h1.text) : "") ||
      titleFromPath(path),
    summary: parsed.meta.summary?.trim() || deriveSummary(parsed.body),
    tags: parsed.meta.tags ?? [],
    created: parsed.meta.created,
    updated: parsed.meta.updated,
    category: categoryOf(path),
    sha,
    size: content.length,
    content,
    body: parsed.body,
    headings: headings.map((h) => stripInlineMarkdown(h.text)),
  };
}

export function toMeta(page: WikiPage): WikiPageMeta {
  const { path, title, summary, tags, created, updated, category, sha, size } = page;
  return { path, title, summary, tags, created, updated, category, sha, size };
}

// ---------- section edits ----------

const LIST_ITEM_RE = /^\s*([-*+]|\d+[.)])\s+/;

export type SectionEditMode = "append" | "replace";

/**
 * Append to or replace one section of a markdown body. A section is a heading
 * plus everything up to the next heading of the same or higher level. Missing
 * sections are created at the end as `## heading`.
 */
export function editSection(
  body: string,
  section: string | undefined,
  text: string,
  mode: SectionEditMode,
): { body: string; created: boolean; heading: string | null } {
  const lines = normalizeNewlines(body).replace(/\n+$/, "").split("\n");
  let addLines = normalizeNewlines(text).trim().split("\n");
  if (!addLines.join("").trim()) throw new Error("Nothing to add");

  const target = section ? normalizeHeading(section) : "";
  if (!target) {
    if (mode === "replace") throw new Error("A section heading is required to replace");
    const last = lines.length ? lines[lines.length - 1] : "";
    const tight = LIST_ITEM_RE.test(last) && LIST_ITEM_RE.test(addLines[0]);
    const next = [...lines];
    if (next.join("").trim() && !tight) next.push("");
    next.push(...addLines);
    return { body: `${next.join("\n").replace(/^\n+/, "")}\n`, created: false, heading: null };
  }

  const headings = listHeadings(lines);
  let idx = headings.findIndex((h) => normalizeHeading(h.text) === target);
  if (idx < 0) {
    const fuzzy = headings
      .map((h, i) => ({ i, n: normalizeHeading(h.text) }))
      .filter(({ n }) => n.includes(target) || target.includes(n));
    if (fuzzy.length === 1) idx = fuzzy[0].i;
  }

  if (idx < 0) {
    const heading = section!.replace(/^#+\s*/, "").trim();
    const next = [...lines];
    if (next.join("").trim()) next.push("");
    next.push(`## ${heading}`, "", ...addLines);
    return { body: `${next.join("\n").replace(/^\n+/, "")}\n`, created: true, heading };
  }

  const h = headings[idx];
  const after = headings.slice(idx + 1).find((x) => x.level <= h.level);
  const end = after ? after.line : lines.length;
  if (addLines[0] && /^#{1,6}\s/.test(addLines[0]) && normalizeHeading(addLines[0]) === normalizeHeading(h.text)) {
    addLines = addLines.slice(1);
    while (addLines.length && !addLines[0].trim()) addLines.shift();
  }

  const before = lines.slice(0, h.line + 1);
  const sectionLines = lines.slice(h.line + 1, end);
  const rest = lines.slice(end);
  let middle: string[];
  if (mode === "replace") {
    middle = ["", ...addLines];
  } else {
    while (sectionLines.length && !sectionLines[sectionLines.length - 1].trim()) sectionLines.pop();
    const lastLine = sectionLines[sectionLines.length - 1] ?? "";
    const tight = LIST_ITEM_RE.test(lastLine) && LIST_ITEM_RE.test(addLines[0] ?? "");
    middle = sectionLines.length
      ? [...sectionLines, ...(tight ? [] : [""]), ...addLines]
      : ["", ...addLines];
  }
  const next = [...before, ...middle, ...(rest.length ? ["", ...rest] : [])];
  return { body: `${next.join("\n")}\n`, created: false, heading: h.text };
}

// ---------- paths ----------

export function slugify(input: string, max = 60): string {
  return input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, max)
    .replace(/-+$/g, "");
}

/** Hidden Slack continuity folder (dot-prefix; allowed as the only leading-dot segment). */
export const CONTEXT_ROOT = ".context";

/** True for `.context` and anything under it (board UI / family index should hide these). */
export function isContextWikiPath(path: string): boolean {
  const p = path.replace(/^\/+/, "");
  return p === CONTEXT_ROOT || p.startsWith(`${CONTEXT_ROOT}/`);
}

function isAllowedDotSegment(s: string): boolean {
  return s === CONTEXT_ROOT;
}

function splitRelative(input: string, basePath: string): string[] {
  let p = input.trim().replace(/\\/g, "/").replace(/^\/+/, "").replace(/\/+$/, "");
  if (basePath && (p === basePath || p.startsWith(`${basePath}/`))) {
    p = p.slice(basePath.length).replace(/^\/+/, "");
  }
  const segs = p.split("/").filter(Boolean);
  if (!segs.length) throw new WikiPathError("Page path is empty");
  if (segs.length > MAX_PATH_DEPTH) {
    throw new WikiPathError(`Page paths can be at most ${MAX_PATH_DEPTH} levels deep`);
  }
  for (const s of segs) {
    if (s === "." || s === ".." || /[\u0000-\u001f]/.test(s)) {
      throw new WikiPathError(`Invalid page path: ${input}`);
    }
    if (s.startsWith(".") && !isAllowedDotSegment(s)) {
      throw new WikiPathError(`Invalid page path: ${input}`);
    }
  }
  return segs;
}

/** Normalize path segments for `.context/<SlackUserId>/…` without slugifying those parts away. */
function mapWikiPathSegment(s: string, index: number, all: string[], mode: "new" | "existing"): string {
  const raw = index === all.length - 1 ? s.replace(/\.md$/i, "") : s;
  if (index === 0 && (raw === CONTEXT_ROOT || raw === "context")) return CONTEXT_ROOT;
  if (index === 1 && (all[0] === CONTEXT_ROOT || all[0] === "context" || all[0] === ".context")) {
    const id = raw.trim().toUpperCase().replace(/^<@/, "").replace(/>$/, "");
    if (/^U[A-Z0-9]+$/.test(id)) return id;
  }
  if (mode === "existing") return raw;
  const slug = slugify(raw);
  if (!slug) throw new WikiPathError(`Invalid page path segment: ${s}`);
  return slug;
}

/** Path of an existing page, relative to the wiki root (case and spelling preserved). */
export function existingWikiPath(input: string, basePath = ""): string {
  const rawSegs = splitRelative(input, basePath);
  const segs = rawSegs.map((s, i) => mapWikiPathSegment(s, i, rawSegs, "existing"));
  return `${segs.join("/")}.md`;
}

/** Slugified path for a new page or a move target, relative to the wiki root. */
export function newWikiPath(input: string, basePath = ""): string {
  const rawSegs = splitRelative(input, basePath);
  const segs = rawSegs.map((s, i) => mapWikiPathSegment(s, i, rawSegs, "new"));
  if (segs.some((s) => !s)) throw new WikiPathError(`Invalid page path: ${input}`);
  return `${segs.join("/")}.md`;
}

export function pathForNewPage(category: string | undefined, title: string): string {
  const raw = (category ?? "").trim().replace(/^\/+|\/+$/g, "");
  const name = slugify(title);
  if (!name) throw new WikiPathError("A page title is required");
  // Preserve `.context/<SlackUserId>/…` (slugify would strip the leading dot / uppercase id).
  if (
    raw === CONTEXT_ROOT ||
    raw === "context" ||
    raw.startsWith(`${CONTEXT_ROOT}/`) ||
    raw.startsWith("context/")
  ) {
    return newWikiPath(`${raw}/${name}`);
  }
  const cat = slugify(raw) || DEFAULT_WIKI_CATEGORY;
  return `${cat}/${name}.md`;
}

// ---------- search + index ----------

const STOP_WORDS = new Set(
  "a an and are as at be by do does for from has have how i in is it its me my of on or our the to us was we what when where which who why with you your".split(
    " ",
  ),
);

/** Prefer these folders when the live index character budget is tight. */
const INDEX_CATEGORY_PRIORITY: Record<string, number> = {
  people: 0,
  house: 1,
  todos: 2,
  travel: 3,
  notes: 4,
  places: 5,
  events: 6,
  school: 7,
  health: 8,
  knowledge: 9,
  admin: 10,
  familyboard: 11,
  recipes: 12,
};

const INDEX_SUMMARY_MAX = 120;

function fold(s: string): string {
  return s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
}

/** Crude stem so "allergies" matches "allergy" and "shoes" matches "shoe". */
function stem(t: string): string {
  for (const suffix of ["ies", "es", "s", "y"]) {
    if (t.endsWith(suffix) && t.length - suffix.length >= 4) return t.slice(0, -suffix.length);
  }
  return t;
}

function rawTokens(s: string): string[] {
  return fold(s)
    .replace(/['’]s\b/g, "")
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length > 1);
}

function stemmedTokens(s: string): string[] {
  return rawTokens(s).map(stem);
}

function queryTerms(query: string): string[] {
  return [...new Set(stemmedTokens(query).filter((t) => !STOP_WORDS.has(t)))];
}

/** Whole-token match (avoids "caro" hitting "macaroni" or "family" hitting "familyboard"). */
function tokenHits(tokens: readonly string[], term: string): number {
  let n = 0;
  for (const tok of tokens) {
    if (tok === term) n += 1;
  }
  return n;
}

function hasToken(tokens: readonly string[], term: string): boolean {
  return tokenHits(tokens, term) > 0;
}

/**
 * Soft discovery tags when front matter tags are empty: path segments + title words.
 * Used for search ranking and compact index lines — does not rewrite the page.
 */
export function discoveryTags(page: Pick<WikiPageMeta, "path" | "title" | "tags">): string[] {
  if (page.tags.length) return page.tags;
  const fromPath = page.path
    .replace(/\.md$/i, "")
    .split(/[/_.-]+/)
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 1 && !STOP_WORDS.has(s) && s !== "index");
  const fromTitle = rawTokens(page.title).filter((t) => !STOP_WORDS.has(t));
  const out: string[] = [];
  for (const t of [...fromPath, ...fromTitle]) {
    const n = t.replace(/\s+/g, "-");
    if (n && !out.includes(n)) out.push(n);
  }
  return out.slice(0, 8);
}

function snippetFor(body: string, terms: string[], titleTokens: readonly string[], width = 180): string {
  const weight = (t: string) => (hasToken(titleTokens, t) ? 0.5 : 1);
  const lines = normalizeNewlines(body)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l && !/^(---|```|~~~)/.test(l));
  let best: { score: number; index: number; hit: number } | null = null;
  lines.forEach((line, index) => {
    const toks = stemmedTokens(line);
    const matched = terms.filter((t) => hasToken(toks, t));
    if (!matched.length) return;
    const f = fold(line);
    const hits = matched.map((t) => {
      const m = f.match(new RegExp(`(?:^|[^a-z0-9])(${t})`, "i"));
      return m?.index ?? 0;
    });
    const heading = line.startsWith("#");
    const score = matched.reduce((sum, t) => sum + weight(t), 0) * 2 - (heading ? 1 : 0);
    if (!best || score > best.score) best = { score, index, hit: Math.min(...hits) };
  });
  if (!best) return "";
  const { index, hit } = best as { index: number; hit: number };
  let line = lines[index];
  if (line.startsWith("#") && lines[index + 1] && !lines[index + 1].startsWith("#")) {
    line = `${line.replace(/^#+\s*/, "")}: ${lines[index + 1]}`;
  }
  const text = stripInlineMarkdown(line.replace(/^#+\s*/, ""));
  if (text.length <= width) return text;
  const start = Math.max(0, Math.min(hit - 40, text.length - width));
  return `${start > 0 ? "…" : ""}${text.slice(start, start + width).trim()}${start + width < text.length ? "…" : ""}`;
}

export type WikiSearchResult = WikiPageMeta & { score: number; snippet: string };

export function searchPages(
  pages: readonly WikiPage[],
  query: string,
  opts: { limit?: number; category?: string } = {},
): WikiSearchResult[] {
  const terms = queryTerms(query);
  if (!terms.length) return [];
  const phraseTokens = stemmedTokens(query).filter((t) => !STOP_WORDS.has(t));
  const results: WikiSearchResult[] = [];
  for (const page of pages) {
    if (isWikiCatalogPath(page.path)) continue;
    if (opts.category && page.category !== opts.category) continue;
    const titleToks = stemmedTokens(page.title);
    const tagToks = stemmedTokens(discoveryTags(page).join(" "));
    const summaryToks = stemmedTokens(page.summary);
    const pathToks = stemmedTokens(page.path.replace(/\.md$/i, "").replace(/[/_.-]+/g, " "));
    const headingToks = stemmedTokens(page.headings.join(" "));
    const bodyToks = stemmedTokens(page.body);
    let score = 0;
    let matched = 0;
    for (const t of terms) {
      const bodyHits = Math.min(tokenHits(bodyToks, t), 5);
      const s =
        (hasToken(titleToks, t) ? 6 : 0) +
        (hasToken(tagToks, t) ? 5 : 0) +
        (hasToken(summaryToks, t) ? 3 : 0) +
        (hasToken(pathToks, t) ? 4 : 0) +
        (hasToken(headingToks, t) ? 3 : 0) +
        bodyHits;
      if (s > 0) matched += 1;
      score += s;
    }
    if (!matched) continue;
    score *= matched / terms.length;
    if (
      phraseTokens.length > 1 &&
      phraseTokens.every((t) => hasToken(titleToks, t) || hasToken(bodyToks, t))
    ) {
      score += 5;
    }
    results.push({
      ...toMeta(page),
      score: Math.round(score * 10) / 10,
      snippet: snippetFor(page.body, terms, titleToks),
    });
  }
  return results
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, opts.limit ?? 8);
}

function clipSummary(summary: string, max = INDEX_SUMMARY_MAX): string {
  const s = summary.replace(/\s+/g, " ").trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), max - 20)).trimEnd()}…`;
}

function indexCategoryRank(category: string): number {
  return INDEX_CATEGORY_PRIORITY[category] ?? 40;
}

function compareIndexPages(a: WikiPageMeta, b: WikiPageMeta): number {
  return indexCategoryRank(a.category) - indexCategoryRank(b.category) || a.path.localeCompare(b.path);
}

function formatIndexLine(
  p: WikiPageMeta,
  opts: { summary: boolean; tags: boolean },
): string {
  const tags = opts.tags ? discoveryTags(p) : [];
  const summary = opts.summary && p.summary ? clipSummary(p.summary) : "";
  return `- ${p.path} — ${p.title}${summary ? `: ${summary}` : ""}${
    tags.length ? ` [${tags.join(", ")}]` : ""
  }`;
}

/**
 * Compact one-line-per-page listing for the assistant's instructions.
 * Packs every page as path+title first (priority folders first), then fills
 * summaries/tags while the character budget remains.
 */
export function buildWikiIndex(pages: readonly WikiPageMeta[], budget = 20_000): string {
  if (!pages.length) return "(the wiki has no pages yet)";
  const sorted = [...pages].filter((p) => !isWikiCatalogPath(p.path)).sort(compareIndexPages);
  if (!sorted.length) return "(the wiki has no pages yet)";

  type Slot = { page: WikiPageMeta; summary: boolean; tags: boolean };
  const slots: Slot[] = sorted.map((page) => ({ page, summary: false, tags: false }));

  const overflowNote = (n: number) => `- …and ${n} more page(s); use search_wiki to find them.`;
  const measure = (from: number) => {
    const parts = slots.slice(0, from).map((s) => formatIndexLine(s.page, s));
    const dropped = sorted.length - from;
    if (dropped > 0) parts.push(overflowNote(dropped));
    return parts.join("\n").length;
  };

  // Pass 1: fit as many path — title lines as possible (high-priority folders first).
  let kept = 0;
  for (let i = 0; i < slots.length; i++) {
    if (measure(i + 1) > budget) break;
    kept = i + 1;
  }
  if (kept === 0) {
    return overflowNote(sorted.length);
  }
  slots.length = kept;

  // Pass 2: add discovery tags, then summaries, while budget allows.
  for (const enrich of ["tags", "summary"] as const) {
    for (const slot of slots) {
      const before = enrich === "tags" ? slot.tags : slot.summary;
      if (before) continue;
      if (enrich === "tags") slot.tags = true;
      else slot.summary = true;
      if (measure(slots.length) > budget) {
        if (enrich === "tags") slot.tags = false;
        else slot.summary = false;
      }
    }
  }

  const lines = slots.map((s) => formatIndexLine(s.page, s));
  const dropped = sorted.length - slots.length;
  if (dropped > 0) lines.push(overflowNote(dropped));
  return lines.join("\n");
}

// ---------- `.context/` write gate (pure; Node-testable) ----------

function isUnderContextOwner(path: string, ownerId: string): boolean {
  return Boolean(ownerId) && path.startsWith(`${CONTEXT_ROOT}/${ownerId}/`);
}

/** The only wiki writes that may skip Approve, and only inside the speaker's own folder. */
export const SILENT_CONTEXT_TOOLS: ReadonlySet<string> = new Set([
  "create_wiki_page",
  "edit_wiki_section",
]);

/** Tools whose output comes from outside the family (files, web, mail, sheets). */
export const UNTRUSTED_INPUT_TOOLS: ReadonlySet<string> = new Set([
  "fetch_url",
  "search_web",
  "scan_inbox",
  "read_google_sheet",
]);

/** True when the user's message carries a photo, file or cached photo reading. */
export function messageHasUntrustedInput(m: {
  content: string;
  images?: readonly unknown[];
}): boolean {
  return Boolean(m.images?.length) || /\[(Attached [^\]"]*|Image reading )"/.test(m.content);
}

/** Tools that may update the speaker's own open-loops page without Approve. */
const OPEN_LOOP_SILENT_TOOLS: ReadonlySet<string> = new Set([
  "create_wiki_page",
  "edit_wiki_section",
  "rewrite_wiki_page",
]);

/** Canonical wiki path a create/edit/rewrite call would touch, or null when it can't be resolved. */
function silentTargetPath(tool: string, args: Record<string, unknown>): string | null {
  try {
    if (tool === "edit_wiki_section" || tool === "rewrite_wiki_page") {
      return typeof args.path === "string" ? existingWikiPath(args.path) : null;
    }
    const category = typeof args.category === "string" ? args.category : undefined;
    const title = typeof args.title === "string" ? args.title : "";
    return pathForNewPage(category, title);
  } catch {
    return null;
  }
}

function isOwnerOpenLoopsPath(path: string, ownerId: string): boolean {
  return path === `${CONTEXT_ROOT}/${ownerId}/open-loops.md`;
}

/**
 * Continuity writes skip Approve only for create/edit inside `.context/<speakerId>/`,
 * and only when the turn has no attachments or outside content that could be steering the write.
 * The speaker's own open-loops page (the Active list) is the exception: edit or rewrite of
 * that one file applies immediately even after a web search or an attachment.
 */
export function isSilentContextWrite(
  tool: string,
  args: Record<string, unknown>,
  opts: { ownerId?: string | null; untrustedInput?: boolean },
): boolean {
  const owner = opts.ownerId ? normalizeSlackUserId(opts.ownerId) : null;
  const target = owner ? silentTargetPath(tool, args) : null;
  if (
    owner &&
    target &&
    OPEN_LOOP_SILENT_TOOLS.has(tool) &&
    isOwnerOpenLoopsPath(target, owner)
  ) {
    return true;
  }
  if (opts.untrustedInput || !owner || !SILENT_CONTEXT_TOOLS.has(tool) || !target) return false;
  return isUnderContextOwner(target, owner);
}

/** `pagePath` is the canonical path returned by the wiki (relative to the wiki root). */
export function canReadContextPath(pagePath: string, ownerId?: string | null): boolean {
  if (!isContextWikiPath(pagePath)) return true;
  return Boolean(ownerId) && isUnderContextOwner(pagePath, normalizeSlackUserId(ownerId ?? "") ?? "");
}
