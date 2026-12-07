/**
 * Parse wiki `people/members.md` into the household name list used by Who's home
 * and the Todos assignee picker.
 *
 * Expected shape (see lugosi/family-wiki):
 *
 *   ## Hugo & Caroline (Parents)
 *   - **Hugo**: Parent (Slack: @lugosi)
 *   - **[Caroline](caroline.md)** (Caro): Parent (Slack: @Caro)
 *
 * Field bullets like `- **Born**:` / `- **Location**:` are ignored (pets stay
 * as field-only sections, not person bullets). Template placeholders like
 * `- **Name**: …` are also ignored.
 */

export const PRESENCE_MEMBERS_WIKI_PATH = "people/members.md";

/** Bold labels that are attributes or doc placeholders, not people. */
const FIELD_LABELS = new Set([
  "born",
  "location",
  "notable info",
  "notable",
  "slack",
  "email",
  "phone",
  "notes",
  "role",
  // Docs / Settings copy use `- **Name**: …` as the bullet shape; if that
  // literal lands in members.md it must not become a roster row.
  "name",
]);

/**
 * `- **Hugo**: …`, `- **[Caroline](caroline.md)**: …`, or
 * `- **[Caroline](caroline.md)** (Caro): …`
 *
 * Group 3 is an optional nickname in parentheses (used to rematch legacy
 * `members/caro` / stored name "Caro" after the display name became Caroline).
 */
const MEMBER_LINE_RE =
  /^-\s+\*\*(?:\[([^\]]+)\]\([^)]+\)|([^*]+))\*\*(?:\s*\(([^)]*)\))?\s*:/;

export type PresenceMember = {
  name: string;
  personPath: string;
  /** Nicknames from `(Caro)` etc. — used only for IP remap, not display. */
  aliases: string[];
};

/** Drop fenced examples so template `- **Born**:` / `## [Name]` never parse. */
export function stripMarkdownFences(raw: string): string {
  return raw.replace(/```[\s\S]*?```/g, "\n");
}

export function memberPersonPathFromName(name: string): string | null {
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  if (!slug) return null;
  return `members/${slug}`;
}

/** Bold label → display name (strips a wiki link wrapper). */
export function memberDisplayNameFromBold(raw: string): string {
  const trimmed = raw.replace(/\s+/g, " ").trim();
  const link = trimmed.match(/^\[([^\]]+)\]\([^)]+\)$/);
  return (link ? link[1] : trimmed).replace(/\s+/g, " ").trim();
}

function normalizeAlias(raw: string): string | null {
  const alias = raw.replace(/\s+/g, " ").trim();
  if (!alias) return null;
  if (FIELD_LABELS.has(alias.toLowerCase())) return null;
  // Skip Slack @handles and similar non-name parentheticals.
  if (alias.startsWith("@")) return null;
  if (/^slack:/i.test(alias)) return null;
  return alias;
}

/**
 * Extract household member display names from a members.md body (with or without
 * frontmatter). Skips attribute bullets (`Born`, `Notable Info`, …), the
 * literal template label `Name`, and pets. Preserves first-seen order.
 */
export function parsePresenceMembersMarkdown(raw: string): PresenceMember[] {
  const body = stripMarkdownFences(
    raw.replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, ""),
  );
  const out: PresenceMember[] = [];
  const seen = new Set<string>();

  for (const line of body.split(/\r?\n/)) {
    const m = MEMBER_LINE_RE.exec(line.trim());
    if (!m) continue;
    const name = memberDisplayNameFromBold(m[1] || m[2] || "");
    if (!name) continue;
    if (FIELD_LABELS.has(name.toLowerCase())) continue;
    // Bracket placeholders like `[Name]` from copied templates.
    if (/^\[.+\]$/.test(name)) continue;
    const personPath = memberPersonPathFromName(name);
    if (!personPath) continue;
    const key = personPath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const aliases: string[] = [];
    const alias = m[3] ? normalizeAlias(m[3]) : null;
    if (alias && alias.toLowerCase() !== name.toLowerCase()) {
      aliases.push(alias);
    }
    out.push({ name, personPath, aliases });
  }

  return out;
}
