/**
 * Pure helpers for FamilyBoard mobile navigation, PWA deep links, and theme-color metadata.
 * Kept dependency-free so unit tests can import it directly under Node.
 */

export type AppTab = "board" | "ai";
export type BoardMobilePane = "calendar" | "home";
export type AiSubView = "chat" | "wiki" | "schedules";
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
    pathname.startsWith("/icons/") ||
    pathname.startsWith("/familyboard/logo")
  );
}

export function parseBoardMobilePane(
  raw: string | null | undefined,
): BoardMobilePane | null {
  if (raw === "calendar" || raw === "home") return raw;
  return null;
}

export function parseAiSubView(raw: string | null | undefined): AiSubView | null {
  if (raw === "chat" || raw === "wiki" || raw === "schedules") return raw;
  // Legacy AI → Tools deep link / localStorage.
  if (raw === "tools") return "schedules";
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

/** In-app shell location mirrored into `history.state` + the query string. */
export type AppHistoryState = {
  tab: AppTab;
  mobilePane: BoardMobilePane;
  aiView: AiSubView;
  wikiFocus: string | null;
};

/**
 * Build `?tab=…&mobile=…` / `?tab=ai&view=…` for History API updates.
 * Uses pushState/replaceState only (no Next.js navigation) so LAN HTTPS
 * cert interstitials are not re-triggered the way `router.replace` can be.
 */
export function buildAppSearch(state: AppHistoryState): string {
  const params = new URLSearchParams();
  params.set("tab", state.tab);
  if (state.tab === "board") {
    params.set("mobile", state.mobilePane);
  } else if (state.aiView === "wiki" && state.wikiFocus === TODOS_WIKI_PATH) {
    // Prefer the first-class Todos shortcut over a long focus= path.
    params.set("view", "todos");
  } else {
    params.set("view", state.aiView);
    if (state.wikiFocus) {
      params.set("focus", state.wikiFocus);
    }
  }
  const q = params.toString();
  return q ? `?${q}` : "";
}

/** Map a phone bottom-bar destination to the shell history snapshot. */
export function appHistoryForMobileDestination(
  dest: MobileNavDestination,
  current: Pick<AppHistoryState, "mobilePane">,
): AppHistoryState {
  if (dest === "calendar" || dest === "home") {
    return {
      tab: "board",
      mobilePane: dest,
      aiView: "chat",
      wikiFocus: null,
    };
  }
  if (dest === "todos") {
    return {
      tab: "ai",
      mobilePane: current.mobilePane,
      aiView: "wiki",
      wikiFocus: TODOS_WIKI_PATH,
    };
  }
  if (dest === "wiki") {
    return {
      tab: "ai",
      mobilePane: current.mobilePane,
      aiView: "wiki",
      wikiFocus: null,
    };
  }
  return {
    tab: "ai",
    mobilePane: current.mobilePane,
    aiView: "chat",
    wikiFocus: null,
  };
}

export function appHistoryFromLocation(
  search: string,
  fallback: AppHistoryState,
): AppHistoryState {
  const deep = parseInitialAppDeepLink(search);
  return {
    tab: deep.tab ?? fallback.tab,
    mobilePane: deep.mobilePane ?? fallback.mobilePane,
    aiView: deep.aiView ?? fallback.aiView,
    wikiFocus:
      deep.tab === "ai" || deep.aiView || deep.wikiFocus
        ? deep.wikiFocus
        : fallback.wikiFocus,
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
  return aiView === "schedules" ? "Schedules" : "Assistant";
}
