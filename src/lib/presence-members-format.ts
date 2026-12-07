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
 * as field-only sections, not person bullets).
 */

export const PRESENCE_MEMBERS_WIKI_PATH = "people/members.md";

/** Bold labels that are attributes, not people. */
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
]);

/**
 * `- **Hugo**: …`, `- **[Caroline](caroline.md)**: …`, or
 * `- **[Caroline](caroline.md)** (Caro): …`
 */
const MEMBER_LINE_RE =
  /^-\s+\*\*(?:\[([^\]]+)\]\([^)]+\)|([^*]+))\*\*(?:\s*\([^)]*\))?\s*:/;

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

/**
 * Extract household member display names from a members.md body (with or without
 * frontmatter). Skips attribute bullets (`Born`, `Notable Info`, …) and pets.
 * Preserves first-seen order.
 */
export function parsePresenceMembersMarkdown(raw: string): { name: string; personPath: string }[] {
  const body = raw.replace(/^---[ \t]*\r?\n[\s\S]*?\r?\n---[ \t]*(?:\r?\n|$)/, "");
  const out: { name: string; personPath: string }[] = [];
  const seen = new Set<string>();

  for (const line of body.split(/\r?\n/)) {
    const m = MEMBER_LINE_RE.exec(line.trim());
    if (!m) continue;
    const name = memberDisplayNameFromBold(m[1] || m[2] || "");
    if (!name) continue;
    if (FIELD_LABELS.has(name.toLowerCase())) continue;
    const personPath = memberPersonPathFromName(name);
    if (!personPath) continue;
    const key = personPath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ name, personPath });
  }

  return out;
}
