/** Compact skill tag shown on a web chat turn (mirrors attachment chips). */
export type AgentSkillUsed = {
  /** Wiki path, e.g. skills/shopping-lists.md */
  path: string;
  /** Display title for the chip */
  title: string;
};

function isSkillPath(path: string): boolean {
  return path.trim().replace(/^\/+/, "").toLowerCase().startsWith("skills/");
}

/**
 * Built-in skills that run via a primary tool without always calling
 * read_wiki_page (they are injected into the system prompt). Wiki skills
 * still win when the model reads skills/*.md first.
 */
const BUILTIN_SKILL_BY_TOOL: Record<string, AgentSkillUsed> = {
  house_dashboard: {
    path: "skills/house-dashboard.md",
    title: "House dashboard",
  },
  strava_training_summary: {
    path: "skills/strava-training.md",
    title: "Strava training",
  },
  petlibro_consumption: {
    path: "skills/cat-diet.md",
    title: "Cat diet & hydration",
  },
};

function skillKey(path: string): string {
  return path.trim().replace(/^\/+/, "").toLowerCase();
}

function titleFromSkillPath(path: string): string {
  const base = path
    .replace(/^\/+/, "")
    .replace(/^skills\//i, "")
    .replace(/\.md$/i, "");
  const words = base.split(/[-_/]+/).filter(Boolean);
  if (!words.length) return "Skill";
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

/** Deduping collector for skills used during one agent turn. */
export function createSkillsUsedCollector() {
  const byPath = new Map<string, AgentSkillUsed>();

  function add(skill: AgentSkillUsed | null | undefined) {
    if (!skill?.path) return;
    const key = skillKey(skill.path);
    if (!key.startsWith("skills/")) return;
    if (byPath.has(key)) return;
    const title = skill.title.trim() || titleFromSkillPath(skill.path);
    byPath.set(key, { path: skill.path.replace(/^\/+/, ""), title });
  }

  /**
   * Record a skill from a successful tool call.
   * - read_wiki_page on skills/* → wiki skill used
   * - primary built-in skill tools → built-in skill (if not already from wiki)
   * - shopping add_todo → shopping-lists skill
   */
  function noteTool(tool: string, response: Record<string, unknown> | undefined, ok: boolean) {
    if (!ok) return;
    if (tool === "read_wiki_page") {
      const path = typeof response?.path === "string" ? response.path : "";
      if (!isSkillPath(path)) return;
      const title =
        typeof response?.title === "string" && response.title.trim()
          ? response.title.trim()
          : titleFromSkillPath(path);
      add({ path, title });
      return;
    }
    if (tool === "add_todo" && response?.shopping === true) {
      add({ path: "skills/shopping-lists.md", title: "Shopping lists" });
      return;
    }
    const builtin = BUILTIN_SKILL_BY_TOOL[tool];
    if (builtin) add(builtin);
  }

  function list(): AgentSkillUsed[] {
    return [...byPath.values()];
  }

  return { noteTool, list, add };
}

/** True when an action chip would duplicate a skill tag (skill wiki reads). */
export function isSkillReadAction(
  action: { tool: string; label: string },
  skills: readonly AgentSkillUsed[] | undefined,
): boolean {
  if (!skills?.length) return false;
  if (action.tool !== "read_wiki_page") return false;
  if (/^Used skill\b/i.test(action.label)) return true;
  return skills.some(
    (s) =>
      action.label.includes(`“${s.title}”`) ||
      action.label.includes(`"${s.title}"`) ||
      action.label.toLowerCase().includes(s.path.toLowerCase()),
  );
}
