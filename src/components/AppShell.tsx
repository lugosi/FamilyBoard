"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Board } from "@/components/Board";
import { OnekoCat } from "@/components/OnekoCat";
import { PrivacyAwayScreensaver } from "@/components/PrivacyAwayScreensaver";
import { GearIcon, SettingsPane } from "@/components/SettingsPane";
import { WikiLlm, type AiClipIntent, type AiViewIntent } from "@/components/WikiLlm";
import {
  MOBILE_NAV_ORDER,
  TODOS_WIKI_PATH,
  activeMobileNavDestination,
  appHistoryForMobileDestination,
  appHistoryFromLocation,
  buildAppSearch,
  defaultAppTab,
  mobileTopBarTitle,
  parseBoardMobilePane,
  parseInitialAppDeepLink,
  type AiSubView,
  type AppHistoryState,
  type AppTab,
  type BoardMobilePane,
  type MobileNavDestination,
} from "@/lib/mobile-nav";
import type { ChatAttachment } from "@/lib/tabular";
import { getTodoDueStatus, type FamilyTodo } from "@/lib/todo-wiki-format";
import { ensureUxContext, trackUx } from "@/lib/ux-client";

export type { AppTab };

const TAB_STORAGE_KEY = "familyboard-tab";
const MOBILE_PANE_STORAGE_KEY = "familyboard-mobile-pane";

function parseTab(raw: string | null | undefined): AppTab | null {
  if (raw === "board" || raw === "ai") return raw;
  if (raw === "widgets") return "board";
  return null;
}

// Query wins, else localStorage. Prefer History API (pushState/replaceState)
// over Next.js router.replace — full navigations can re-trigger Chrome cert /
// "not private" interstitials on LAN HTTPS.
function readInitialTab(): AppTab {
  try {
    const deep = parseInitialAppDeepLink(window.location.search);
    if (deep.tab) return deep.tab;
  } catch {
    /* ignore */
  }
  try {
    const stored = parseTab(localStorage.getItem(TAB_STORAGE_KEY));
    if (stored) return stored;
  } catch {
    /* ignore */
  }
  const mobile =
    typeof window !== "undefined" &&
    window.matchMedia("(max-width: 767px)").matches;
  return defaultAppTab(mobile);
}

function readInitialMobilePane(): BoardMobilePane {
  try {
    const deep = parseInitialAppDeepLink(window.location.search);
    if (deep.mobilePane) return deep.mobilePane;
  } catch {
    /* ignore */
  }
  try {
    return (
      parseBoardMobilePane(localStorage.getItem(MOBILE_PANE_STORAGE_KEY)) ??
      "calendar"
    );
  } catch {
    return "calendar";
  }
}

function historySnapshot(
  tab: AppTab,
  mobilePane: BoardMobilePane,
  ai: { view: AiSubView; wikiShowingTodos: boolean },
): AppHistoryState {
  if (tab === "board") {
    return {
      tab: "board",
      mobilePane,
      aiView: "chat",
      wikiFocus: null,
    };
  }
  const wikiFocus =
    ai.view === "wiki" && ai.wikiShowingTodos ? TODOS_WIKI_PATH : null;
  return {
    tab: "ai",
    mobilePane,
    aiView: ai.view,
    wikiFocus,
  };
}

function writeHistory(state: AppHistoryState, mode: "push" | "replace") {
  if (typeof window === "undefined") return;
  const search = buildAppSearch(state);
  const url = `${window.location.pathname}${search}${window.location.hash}`;
  const payload = { familyboard: state };
  const same =
    window.location.pathname + window.location.search + window.location.hash ===
    url;
  if (mode === "push" && same) {
    window.history.replaceState(payload, "", url);
    return;
  }
  if (mode === "replace") {
    window.history.replaceState(payload, "", url);
  } else {
    window.history.pushState(payload, "", url);
  }
}

const subscribeNoop = () => () => {};

function localTodayKey(): string {
  return new Intl.DateTimeFormat("en-CA", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function RobotIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="5" y="8" width="14" height="11" rx="2.5" />
      <path d="M12 8V5" />
      <circle cx="12" cy="4" r="1" fill="currentColor" stroke="none" />
      <circle cx="9" cy="13" r="1.1" fill="currentColor" stroke="none" />
      <circle cx="15" cy="13" r="1.1" fill="currentColor" stroke="none" />
      <path d="M9 16.5h6" />
      <path d="M3.5 12.5h1.5M19 12.5h1.5" />
    </svg>
  );
}

function CalendarNavIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3" y="4.5" width="18" height="16.5" rx="2.5" />
      <path d="M8 2.5v4M16 2.5v4M3 9.5h18" />
    </svg>
  );
}

function HomeNavIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5.5 9.5V20h13V9.5" />
      <path d="M9.5 20v-6h5v6" />
    </svg>
  );
}

function TodosNavIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
      <path d="m8.2 12.2 2.5 2.5 5.2-5.4" />
    </svg>
  );
}

function WikiNavIcon({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h12.5v17H7a2.5 2.5 0 0 0-2.5 2.5V5.5Z" />
      <path d="M4.5 19.5A2.5 2.5 0 0 1 7 17h12.5" />
    </svg>
  );
}

export function AppShell() {
  // Server snapshot is always Board/calendar so SSR markup is stable; client snapshot
  // reads ?tab= / ?mobile= / localStorage. Picked state overrides after user taps.
  const storedTab = useSyncExternalStore(
    subscribeNoop,
    readInitialTab,
    () => "board" as AppTab,
  );
  const storedMobilePane = useSyncExternalStore(
    subscribeNoop,
    readInitialMobilePane,
    () => "calendar" as BoardMobilePane,
  );
  const [pickedTab, setPickedTab] = useState<AppTab | null>(null);
  const [pickedMobilePane, setPickedMobilePane] = useState<BoardMobilePane | null>(
    null,
  );
  const tab = pickedTab ?? storedTab;
  const mobilePane = pickedMobilePane ?? storedMobilePane;

  const [boardChatOpen, setBoardChatOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [navActionsSlot, setNavActionsSlot] = useState<HTMLElement | null>(null);
  const [aiIntent, setAiIntent] = useState<AiViewIntent | null>(null);
  const [clipIntent, setClipIntent] = useState<AiClipIntent | null>(null);
  const [aiState, setAiState] = useState<{
    view: AiSubView;
    wikiShowingTodos: boolean;
  }>({ view: "chat", wikiShowingTodos: false });
  const [todoCounts, setTodoCounts] = useState<{
    open: number;
    overdue: number;
  } | null>(null);
  /** Skip pushState while applying browser Back/Forward. */
  const applyingHistoryRef = useRef(false);
  const tabRef = useRef(tab);
  const mobilePaneRef = useRef(mobilePane);
  const aiStateRef = useRef(aiState);
  useEffect(() => {
    tabRef.current = tab;
    mobilePaneRef.current = mobilePane;
    aiStateRef.current = aiState;
  }, [tab, mobilePane, aiState]);

  const persistTab = useCallback((next: AppTab) => {
    setPickedTab(next);
    if (next === "ai") setBoardChatOpen(false);
    try {
      localStorage.setItem(TAB_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const persistMobilePane = useCallback((next: BoardMobilePane) => {
    setPickedMobilePane(next);
    try {
      localStorage.setItem(MOBILE_PANE_STORAGE_KEY, next);
    } catch {
      /* ignore */
    }
  }, []);

  const applyAiDestination = useCallback((next: AppHistoryState) => {
    const nonce = Date.now() + Math.random();
    if (next.tab !== "ai") return;
    if (next.aiView === "wiki" && next.wikiFocus === TODOS_WIKI_PATH) {
      setAiIntent({ view: "wiki", focusPath: TODOS_WIKI_PATH, nonce });
      return;
    }
    if (next.aiView === "wiki") {
      setAiIntent({
        view: "wiki",
        focusPath: next.wikiFocus || "__index__",
        nonce,
      });
      return;
    }
    setAiIntent({ view: next.aiView, nonce });
  }, []);

  const selectTab = useCallback(
    (next: AppTab) => {
      const from = tabRef.current;
      persistTab(next);
      if (from !== next) {
        trackUx("shell.tab", { from, to: next });
      }
      if (applyingHistoryRef.current) return;
      const snap = historySnapshot(
        next,
        mobilePaneRef.current,
        aiStateRef.current,
      );
      writeHistory(snap, "push");
    },
    [persistTab],
  );

  const selectMobileDestination = useCallback(
    (dest: MobileNavDestination) => {
      setBoardChatOpen(false);
      const next = appHistoryForMobileDestination(dest, {
        mobilePane: mobilePaneRef.current,
      });
      trackUx("shell.mobile", { to: dest });
      if (next.tab === "board") {
        persistMobilePane(next.mobilePane);
        persistTab("board");
      } else {
        persistTab("ai");
        applyAiDestination(next);
      }
      if (!applyingHistoryRef.current) {
        writeHistory(next, "push");
      }
    },
    [applyAiDestination, persistMobilePane, persistTab],
  );

  // Seed the current history entry with shell state, then honor Back/Forward.
  useEffect(() => {
    const initial = historySnapshot(
      tabRef.current,
      mobilePaneRef.current,
      aiStateRef.current,
    );
    writeHistory(initial, "replace");

    const onPopState = () => {
      const fallback = historySnapshot(
        tabRef.current,
        mobilePaneRef.current,
        aiStateRef.current,
      );
      const next = appHistoryFromLocation(window.location.search, fallback);
      applyingHistoryRef.current = true;
      try {
        if (next.tab === "board") {
          persistMobilePane(next.mobilePane);
          persistTab("board");
        } else {
          persistTab("ai");
          applyAiDestination(next);
        }
      } finally {
        // Defer clear so the select* callbacks above see the flag.
        queueMicrotask(() => {
          applyingHistoryRef.current = false;
        });
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applyAiDestination, persistMobilePane, persistTab]);

  const onAiHistoryNavigate = useCallback(
    (loc: { view: AiSubView; wikiFocus: string | null }) => {
      if (applyingHistoryRef.current) return;
      trackUx("shell.ai_view", {
        to: loc.view,
        todos: loc.wikiFocus === TODOS_WIKI_PATH,
      });
      writeHistory(
        {
          tab: "ai",
          mobilePane: mobilePaneRef.current,
          aiView: loc.view,
          wikiFocus: loc.wikiFocus,
        },
        "push",
      );
    },
    [],
  );

  const openBoardChat = useCallback(() => {
    trackUx("shell.ask", { open: true });
    setBoardChatOpen(true);
  }, []);
  const closeBoardChat = useCallback(() => {
    trackUx("shell.ask", { open: false });
    setBoardChatOpen(false);
  }, []);
  /** Calendar (and similar) clips: desktop opens Ask overlay; phones jump to AI chat. */
  const clipToChat = useCallback(
    (attachment: ChatAttachment) => {
      trackUx("shell.clip_to_chat", {
        kind: (() => {
          const path = attachment.name.replace(/^\/+/, "").toLowerCase();
          if (path.startsWith("calendar/")) return "calendar";
          if (path.startsWith("nest/presence-heat")) return "presence_heat";
          return attachment.kind;
        })(),
      });
      setClipIntent({ attachment, nonce: Date.now() + Math.random() });
      setSettingsOpen(false);
      const desktop =
        typeof window !== "undefined" &&
        window.matchMedia("(min-width: 768px)").matches;
      if (desktop) {
        setBoardChatOpen(true);
        return;
      }
      selectMobileDestination("ai");
    },
    [selectMobileDestination],
  );
  const openSettings = useCallback(() => {
    setBoardChatOpen(false);
    trackUx("shell.settings", { open: true });
    setSettingsOpen(true);
  }, []);
  const closeSettings = useCallback(() => {
    trackUx("shell.settings", { open: false });
    setSettingsOpen(false);
  }, []);

  useEffect(() => {
    void ensureUxContext();
  }, []);

  useEffect(() => {
    const onVis = () => {
      trackUx("shell.visibility", { visible: document.visibilityState === "visible" });
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // Light initial fetch for the mobile bottom-bar Todos badge.
  useEffect(() => {
    const ac = new AbortController();
    fetch("/api/todos", { signal: ac.signal })
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { todos?: FamilyTodo[] } | null) => {
        if (!json?.todos || ac.signal.aborted) return;
        const today = localTodayKey();
        const open = json.todos.filter((t) => !t.done);
        const overdue = open.filter(
          (t) => getTodoDueStatus(t, today) === "overdue",
        ).length;
        setTodoCounts({ open: open.length, overdue });
      })
      .catch(() => {
        /* non-fatal */
      });
    return () => ac.abort();
  }, []);

  useEffect(() => {
    if (!boardChatOpen && !settingsOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      setBoardChatOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [boardChatOpen, settingsOpen]);

  const showAiPage = tab === "ai" && !settingsOpen;
  const showAiOverlay = tab === "board" && boardChatOpen && !settingsOpen;
  const wikiActive = showAiPage || showAiOverlay;
  const showBoardAsk = tab === "board" && !settingsOpen;

  const activeMobileDest = activeMobileNavDestination({
    tab,
    mobilePane,
    aiView: aiState.view,
    wikiShowingTodos: aiState.wikiShowingTodos,
  });
  const mobileTitle = settingsOpen
    ? "Settings"
    : mobileTopBarTitle(activeMobileDest, aiState.view);

  return (
    // fixed inset-0 (not h-dvh): on iOS Safari/PWA, dvh can sit short of the
    // visual viewport and leave an empty strip below the bottom tab bar.
    <div className="fixed inset-0 flex min-h-0 flex-col overflow-hidden bg-slate-950 text-slate-100">
      <nav
        className="pt-safe relative z-40 flex min-h-12 shrink-0 items-center border-b border-slate-800 bg-slate-950/90 px-3 py-1.5 backdrop-blur-md sm:px-4 md:min-h-0"
        aria-label="Main"
      >
        {/* Mobile header title — bottom bar handles primary tab switching on phones. */}
        <div className="flex min-w-0 items-center gap-2 md:hidden">
          <span className="truncate text-base font-semibold tracking-tight text-white">
            {mobileTitle}
          </span>
        </div>

        {/* Desktop / tablet top segmented tabs (preserved verbatim for wall displays & QA). */}
        <div className="hidden rounded-md border border-slate-800 bg-slate-900/80 p-0.5 md:inline-flex">
          {(
            [
              { id: "board" as const, label: "Board" },
              { id: "ai" as const, label: "AI" },
            ] as const
          ).map(({ id, label }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => selectTab(id)}
                className={`rounded-md px-3.5 py-1.5 text-base font-semibold tracking-wide ${
                  active
                    ? "bg-slate-800 text-white shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }`}
                aria-current={active ? "page" : undefined}
              >
                {label}
              </button>
            );
          })}
        </div>
        {showBoardAsk ? (
          <button
            type="button"
            className="ml-2 hidden items-center gap-2 rounded-md border border-slate-700 bg-slate-900/80 px-2.5 py-1.5 text-sm font-medium text-slate-200 hover:border-sky-500/60 hover:bg-slate-800 hover:text-white md:inline-flex sm:ml-3 sm:px-3"
            onClick={openBoardChat}
            aria-label="Open assistant chat"
            title="Assistant"
          >
            <RobotIcon className="h-4 w-4 text-sky-300" />
            <span>Ask</span>
          </button>
        ) : null}
        <div className="ml-auto flex items-center gap-2">
          {!settingsOpen ? (
            <div ref={setNavActionsSlot} className="flex items-center" />
          ) : null}
          <button
            type="button"
            className={`inline-flex h-9 w-9 items-center justify-center rounded-md border ${
              settingsOpen
                ? "border-sky-500 bg-sky-600 text-white hover:bg-sky-500"
                : "border-slate-700 bg-slate-900/80 text-slate-300 hover:border-slate-500 hover:text-white"
            }`}
            onClick={() => (settingsOpen ? closeSettings() : openSettings())}
            aria-pressed={settingsOpen}
            aria-label={settingsOpen ? "Close settings" : "Open settings"}
            title="Settings"
          >
            <GearIcon className="h-5 w-5" />
          </button>
        </div>
      </nav>

      <div className="relative min-h-0 min-w-0 flex-1 overflow-hidden">
        {settingsOpen ? (
          <div className="absolute inset-0 z-50 h-full min-h-0">
            <SettingsPane onClose={closeSettings} />
          </div>
        ) : null}
        {/* Keep both trees mounted for instant return, but park inactive ones
            (null render + paused polls) so tab flips do not reconcile both megatrees. */}
        <div
          className={
            tab === "board" && !settingsOpen
              ? "h-full min-h-0"
              : "hidden"
          }
          aria-hidden={tab !== "board" || settingsOpen}
        >
          <Board
            visible={tab === "board" && !settingsOpen}
            navActionsSlot={
              tab === "board" && !settingsOpen ? navActionsSlot : null
            }
            mobilePane={mobilePane}
            onClipToChat={clipToChat}
          />
        </div>

        <div
          className={
            settingsOpen
              ? "hidden"
              : showAiPage
                ? "h-full min-h-0"
                : showAiOverlay
                  ? "absolute inset-0 z-50 flex items-stretch justify-center p-0 sm:items-center sm:p-4"
                  : "hidden"
          }
          aria-hidden={!wikiActive || settingsOpen}
        >
          {showAiOverlay ? (
            <button
              type="button"
              className="absolute inset-0 bg-slate-950/70 backdrop-blur-[2px]"
              aria-label="Close assistant"
              onClick={closeBoardChat}
            />
          ) : null}
          <div
            className={
              showAiOverlay
                ? "relative z-10 flex h-full max-h-dvh w-full max-w-3xl flex-col overflow-hidden rounded-none border-slate-700 bg-slate-950 shadow-2xl shadow-black/50 sm:h-[min(88dvh,52rem)] sm:max-h-[min(92dvh,54rem)] sm:rounded-md sm:border"
                : "h-full min-h-0"
            }
            role={showAiOverlay ? "dialog" : undefined}
            aria-modal={showAiOverlay ? true : undefined}
            aria-label={showAiOverlay ? "Assistant chat" : undefined}
          >
            <WikiLlm
              active={wikiActive}
              variant={showAiOverlay ? "overlay" : "page"}
              onClose={showAiOverlay ? closeBoardChat : undefined}
              externalViewIntent={showAiPage ? aiIntent : null}
              externalClipIntent={clipIntent}
              onViewStateChange={showAiPage ? setAiState : undefined}
              onTodoCountsChange={setTodoCounts}
              onAiHistoryNavigate={showAiPage ? onAiHistoryNavigate : undefined}
            />
          </div>
        </div>
      </div>

      {/* Mobile thumb-reachable bottom navigation bar — AI first.
          Bar background extends into the home-indicator inset (pb-safe); icons
          stay above it so we do not add a second empty strip under the shell. */}
      <nav
        className="pb-safe relative z-40 shrink-0 border-t border-slate-800/90 bg-slate-950 md:hidden"
        aria-label="Mobile navigation"
      >
        <div className="grid grid-cols-5">
        {MOBILE_NAV_ORDER.map((id) => {
          const Meta =
            id === "ai"
              ? { label: "AI", Icon: RobotIcon }
              : id === "calendar"
                ? { label: "Calendar", Icon: CalendarNavIcon }
                : id === "home"
                  ? { label: "Home", Icon: HomeNavIcon }
                  : id === "todos"
                    ? { label: "Todos", Icon: TodosNavIcon }
                    : { label: "Wiki", Icon: WikiNavIcon };
          const { label, Icon } = Meta;
          const active = activeMobileDest === id;
          const showBadge =
            id === "todos" && todoCounts && todoCounts.open > 0;
          return (
            <button
              key={id}
              type="button"
              onClick={() => selectMobileDestination(id)}
              aria-current={active ? "page" : undefined}
              className={`relative flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 py-1 text-[11px] font-medium transition-colors ${
                active
                  ? "text-sky-300"
                  : "text-slate-400 active:text-slate-200"
              }`}
            >
              {active ? (
                <span
                  aria-hidden
                  className="absolute top-0 left-1/2 h-0.5 w-8 -translate-x-1/2 rounded-full bg-sky-400"
                />
              ) : null}
              <span className="relative flex items-center justify-center">
                <Icon className="h-5 w-5" />
                {showBadge ? (
                  <span
                    className={`absolute -top-1.5 -right-2.5 flex min-w-[1.1rem] items-center justify-center rounded-full px-1 text-[10px] font-bold leading-4 tabular-nums ${
                      todoCounts.overdue > 0
                        ? "bg-rose-500 text-white"
                        : "bg-sky-500 text-slate-950"
                    }`}
                  >
                    {todoCounts.open > 99 ? "99+" : todoCounts.open}
                  </span>
                ) : null}
              </span>
              <span className="leading-none">{label}</span>
            </button>
          );
        })}
        </div>
      </nav>

      {/* Desktop fine-pointer only; park on AI/Settings so Board calendar is not
          sharing a sprite RAF/wander loop with the chat megatree. */}
      <OnekoCat enabled={tab === "board" && !settingsOpen} />
      <PrivacyAwayScreensaver />
    </div>
  );
}
