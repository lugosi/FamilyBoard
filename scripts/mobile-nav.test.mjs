import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  MOBILE_NAV_ORDER,
  TODOS_WIKI_PATH,
  activeMobileNavDestination,
  appHistoryForMobileDestination,
  appHistoryFromLocation,
  buildAppSearch,
  defaultAppTab,
  isPwaPublicPath,
  mobileTopBarTitle,
  parseAiSubView,
  parseBoardMobilePane,
  parseInitialAppDeepLink,
  themeMetaColor,
} from "../src/lib/mobile-nav.ts";

test("isPwaPublicPath allows manifest, service worker, and PWA icons", () => {
  assert.equal(isPwaPublicPath("/manifest.webmanifest"), true);
  assert.equal(isPwaPublicPath("/sw.js"), true);
  assert.equal(isPwaPublicPath("/icons/icon-192.png"), true);
  assert.equal(isPwaPublicPath("/icons/apple-touch-icon.png"), true);
  assert.equal(isPwaPublicPath("/familyboard/logo-128.png"), true);
  assert.equal(isPwaPublicPath("/familyboard/logo.png"), true);
  assert.equal(isPwaPublicPath("/api/board"), false);
  assert.equal(isPwaPublicPath("/"), false);
});

test("themeMetaColor maps every board theme to a dark hex status bar color", () => {
  for (const theme of ["slate", "midnight", "forest", "ember", "github", "plum"]) {
    const color = themeMetaColor(theme);
    assert.match(color, /^#[0-9a-f]{6}$/i);
  }
  assert.equal(themeMetaColor("unknown"), themeMetaColor("slate"));
  assert.equal(themeMetaColor(null), themeMetaColor("slate"));
});

test("parseInitialAppDeepLink resolves PWA shortcut URLs", () => {
  assert.deepEqual(parseInitialAppDeepLink("?tab=board&mobile=home"), {
    tab: "board",
    mobilePane: "home",
    aiView: null,
    wikiFocus: null,
  });

  assert.deepEqual(
    parseInitialAppDeepLink(`?tab=ai&view=wiki&focus=${encodeURIComponent(TODOS_WIKI_PATH)}`),
    {
      tab: "ai",
      mobilePane: null,
      aiView: "wiki",
      wikiFocus: TODOS_WIKI_PATH,
    },
  );

  // Focus without explicit tab/view still routes to AI -> Wiki.
  assert.deepEqual(parseInitialAppDeepLink("?focus=house/wifi.md"), {
    tab: "ai",
    mobilePane: null,
    aiView: "wiki",
    wikiFocus: "house/wifi.md",
  });

  // ?view=todos opens the interactive checklist.
  assert.deepEqual(parseInitialAppDeepLink("?view=todos"), {
    tab: "ai",
    mobilePane: null,
    aiView: "wiki",
    wikiFocus: TODOS_WIKI_PATH,
  });

  // Legacy ?tab=widgets lands on Board -> Home pane on phones.
  assert.deepEqual(parseInitialAppDeepLink("?tab=widgets"), {
    tab: "board",
    mobilePane: "home",
    aiView: null,
    wikiFocus: null,
  });
});

test("parseBoardMobilePane and parseAiSubView reject invalid values", () => {
  assert.equal(parseBoardMobilePane("calendar"), "calendar");
  assert.equal(parseBoardMobilePane("home"), "home");
  assert.equal(parseBoardMobilePane("other"), null);

  assert.equal(parseAiSubView("chat"), "chat");
  assert.equal(parseAiSubView("wiki"), "wiki");
  assert.equal(parseAiSubView("schedules"), "schedules");
  assert.equal(parseAiSubView("tools"), "schedules"); // legacy alias
  assert.equal(parseAiSubView("invalid"), null);
});

test("mobile nav puts AI first; phones default to AI tab", () => {
  assert.deepEqual([...MOBILE_NAV_ORDER], ["ai", "calendar", "home", "todos", "wiki"]);
  assert.equal(defaultAppTab(true), "ai");
  assert.equal(defaultAppTab(false), "board");
});

test("activeMobileNavDestination and mobileTopBarTitle stay consistent", () => {
  assert.equal(
    activeMobileNavDestination({
      tab: "board",
      mobilePane: "calendar",
      aiView: "chat",
      wikiShowingTodos: false,
    }),
    "calendar",
  );
  assert.equal(
    activeMobileNavDestination({
      tab: "board",
      mobilePane: "home",
      aiView: "chat",
      wikiShowingTodos: false,
    }),
    "home",
  );
  assert.equal(
    activeMobileNavDestination({
      tab: "ai",
      mobilePane: "calendar",
      aiView: "wiki",
      wikiShowingTodos: true,
    }),
    "todos",
  );
  assert.equal(
    activeMobileNavDestination({
      tab: "ai",
      mobilePane: "calendar",
      aiView: "wiki",
      wikiShowingTodos: false,
    }),
    "wiki",
  );
  assert.equal(
    activeMobileNavDestination({
      tab: "ai",
      mobilePane: "calendar",
      aiView: "schedules",
      wikiShowingTodos: false,
    }),
    "ai",
  );

  assert.equal(mobileTopBarTitle("calendar", "chat"), "Calendar");
  assert.equal(mobileTopBarTitle("home", "chat"), "Home");
  assert.equal(mobileTopBarTitle("todos", "wiki"), "Todos");
  assert.equal(mobileTopBarTitle("wiki", "wiki"), "Wiki");
  assert.equal(mobileTopBarTitle("ai", "chat"), "Assistant");
  assert.equal(mobileTopBarTitle("ai", "schedules"), "Schedules");
});

test("buildAppSearch and appHistory helpers keep Back-friendly query strings", () => {
  assert.equal(
    buildAppSearch({
      tab: "board",
      mobilePane: "home",
      aiView: "chat",
      wikiFocus: null,
    }),
    "?tab=board&mobile=home",
  );
  assert.equal(
    buildAppSearch({
      tab: "ai",
      mobilePane: "calendar",
      aiView: "wiki",
      wikiFocus: TODOS_WIKI_PATH,
    }),
    "?tab=ai&view=todos",
  );
  assert.equal(
    buildAppSearch({
      tab: "ai",
      mobilePane: "calendar",
      aiView: "chat",
      wikiFocus: null,
    }),
    "?tab=ai&view=chat",
  );

  assert.deepEqual(
    appHistoryForMobileDestination("todos", { mobilePane: "home" }),
    {
      tab: "ai",
      mobilePane: "home",
      aiView: "wiki",
      wikiFocus: TODOS_WIKI_PATH,
    },
  );
  assert.deepEqual(
    appHistoryFromLocation("?tab=board&mobile=calendar", {
      tab: "ai",
      mobilePane: "home",
      aiView: "chat",
      wikiFocus: null,
    }),
    {
      tab: "board",
      mobilePane: "calendar",
      aiView: "chat",
      wikiFocus: null,
    },
  );
});

test("PWA assets exist on disk and service worker never caches /api/ routes", () => {
  const repoRoot = path.resolve(import.meta.dirname, "..");
  for (const rel of [
    "public/sw.js",
    "public/icons/icon-192.png",
    "public/icons/icon-512.png",
    "public/icons/icon-maskable-512.png",
    "public/icons/apple-touch-icon.png",
    "public/familyboard/logo-128.png",
    "public/familyboard/logo.png",
  ]) {
    const full = path.join(repoRoot, rel);
    assert.ok(fs.existsSync(full), `Expected ${rel} to exist`);
    assert.ok(fs.statSync(full).size > 0, `Expected ${rel} to be non-empty`);
  }

  const swSource = fs.readFileSync(path.join(repoRoot, "public/sw.js"), "utf8");
  assert.match(swSource, /url\.pathname\.startsWith\("\/api\/"\)/);
  assert.match(swSource, /url\.pathname === "\/unlock"/);
  assert.match(swSource, /\/familyboard\/logo-128\.png/);
});
