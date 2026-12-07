/**
 * Pure helpers for FamilyBoard mobile navigation, PWA deep links, and theme-color metadata.
 * Kept dependency-free so unit tests can import it directly under Node.
 */

export type AppTab = "board" | "ai";
export type BoardMobilePane = "calendar" | "home";
export type AiSubView = "chat" | "wiki" | "tools";
export type MobileNavDestination = "calendar" | "home" | "todos" | "ai" | "wiki";

/** Phone bottom-bar order — AI first so chat is the default thumb target. */
export const MOBILE_NAV_ORDER: readonly MobileNavDestination[] = [
  "ai",
  "calendar",
  "home",
  "todos",
  "wiki",
] as const;

export const TODOS_WIKI_PATH = "todos/list.md";

/** Default top-level tab when nothing is stored / deep-linked. */
export function defaultAppTab(isMobileViewport: boolean): AppTab {
  return isMobileViewport ? "ai" : "board";
}

const THEME_META_COLORS: Record<string, string> = {
  slate: "#020617",
  midnight: "#07051a",
  forest: "#03100b",
  ember: "#120a05",
  github: "#0d1117",
  plum: "#120615",
};

export function themeMetaColor(theme: string | null | undefined): string {
  if (!theme) return THEME_META_COLORS.slate;
  return THEME_META_COLORS[theme] ?? THEME_META_COLORS.slate;
}

export function isPwaPublicPath(pathname: string): boolean {
  return (
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname.startsWith("/icons/")
  );
}

export function parseBoardMobilePane(
  raw: string | null | undefined,
): BoardMobilePane | null {
  if (raw === "calendar" || raw === "home") return raw;
  return null;
}

export function parseAiSubView(raw: string | null | undefined): AiSubView | null {
  if (raw === "chat" || raw === "wiki" || raw === "tools") return raw;
  return null;
}

export function parseInitialAppDeepLink(search: string): {
  tab: AppTab | null;
  mobilePane: BoardMobilePane | null;
  aiView: AiSubView | null;
  wikiFocus: string | null;
} {
  const params = new URLSearchParams(search);
  const rawTab = params.get("tab");
  let tab: AppTab | null = null;
  if (rawTab === "board" || rawTab === "ai") tab = rawTab;
  else if (rawTab === "widgets") tab = "board";

  const mobilePane =
    parseBoardMobilePane(params.get("mobile")) ??
    (rawTab === "widgets" ? "home" : null);

  const rawView = params.get("view");
  let aiView = parseAiSubView(rawView);
  let wikiFocus = params.get("focus")?.trim() || null;

  // ?view=todos is a first-class shortcut alias for the interactive checklist.
  if (rawView === "todos") {
    aiView = "wiki";
    wikiFocus = wikiFocus || TODOS_WIKI_PATH;
  }

  // If a shortcut specifies ?view=... or ?focus=... without ?tab=, jump to AI.
  if (!tab && (aiView || wikiFocus || rawView === "todos")) {
    tab = "ai";
  }

  return {
    tab,
    mobilePane,
    aiView: wikiFocus && !aiView ? "wiki" : aiView,
    wikiFocus,
  };
}

export function activeMobileNavDestination(state: {
  tab: AppTab;
  mobilePane: BoardMobilePane;
  aiView: AiSubView;
  wikiShowingTodos: boolean;
}): MobileNavDestination {
  if (state.tab === "board") {
    return state.mobilePane === "home" ? "home" : "calendar";
  }
  if (state.aiView === "wiki") {
    return state.wikiShowingTodos ? "todos" : "wiki";
  }
  return "ai";
}

export function mobileTopBarTitle(dest: MobileNavDestination, aiView: AiSubView): string {
  if (dest === "calendar") return "Calendar";
  if (dest === "home") return "Home";
  if (dest === "todos") return "Todos";
  if (dest === "wiki") return "Wiki";
  return aiView === "tools" ? "Tools" : "Assistant";
}
