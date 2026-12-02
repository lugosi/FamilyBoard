/** Pure helpers: which wiki people pages count as presence candidates. */

import { extractSlackUserIdFromPage, parseFrontmatter } from "./wiki-format";

/**
 * True for real person profiles — not cats, relationship indexes, bike-fit notes, etc.
 * Opt in with frontmatter `slack: U…`, `presence: true`, or tags person/member/family-member/presence.
 */
export function isPresenceEligibleWikiPerson(content: string): boolean {
  if (extractSlackUserIdFromPage(content)) return true;
  const parsed = parseFrontmatter(content);
  const tags = parsed.meta.tags ?? [];
  if (
    tags.some((t) =>
      ["person", "member", "family-member", "presence"].includes(t),
    )
  ) {
    return true;
  }
  if (
    /^---[\s\S]*?\npresence:\s*(?:true|yes|1|on)\s*(?:\n|$)/im.test(content)
  ) {
    return true;
  }
  return false;
}
