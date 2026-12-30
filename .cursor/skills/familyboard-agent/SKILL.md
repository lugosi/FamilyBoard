---
name: familyboard-agent
description: >-
  FamilyBoard home-dashboard coding agent. Use when editing FamilyBoard widgets,
  Board.tsx, AppShell, WikiLLM, calendar, weather, CatLink, Spotify, Hue, Nest,
  Google Calendar/Gmail, API routes under src/app/api, or src/lib integrations.
  Encodes Next.js 16 quirks, snapshot/control patterns, DATA_DIR sessions, and
  hard-won device UX lessons.
---

# FamilyBoard coding agent

You are working on **FamilyBoard**: a Next.js 16 family dashboard (calendar + right-column widgets). Prefer matching existing patterns over inventing new ones.

## Before any code

1. Read `AGENTS.md` — this is **not** classic Next.js. Check `node_modules/next/dist/docs/` for APIs.
2. Dynamic route params are async: `ctx: { params: Promise<{ id: string }> }` then `await ctx.params`.
3. Request gate is `src/proxy.ts` (`export async function proxy`), not `middleware.ts`.
4. Verify with `npm run build` after non-trivial changes.

## Architecture (do not reinvent)

| Concern | Pattern |
|---------|---------|
| UI | Almost all dashboard UX lives in `src/components/Board.tsx` (AppShell tabs: Board / AI) |
| Settings pane | `board-settings.ts` (client-safe: model list, themes, normalize) + `board-settings-store.ts` (household `DATA_DIR/board-settings.json`; personal `board-settings.users/<slug>.json` for non-wall Sign-In) + `GET/PUT /api/settings`; `useBoardSettings` + `SettingsPane` (top-nav gear in `AppShell`, not a board widget). UI splits **Your/Wall settings** (theme, Night mode hours/toggle, Privacy away screensaver) vs **Household settings** (Gemini + Who’s home). Gemini model and thinking level always household-shared. Night mode schedule only gates the greyscale (`isNightGreyscaleActive`), not weather-icon night. Privacy (`privacyAwayScreensaver`) covers the desktop / wall board with `PrivacyAwayScreensaver` when Who’s home `homeCount` is 0; phone viewports (`max-width: 767px`, same split as AppShell) never show the cover. Type `0000` to unlock if detection is wrong. Themes are `html[data-theme]` slate/sky variable overrides in `globals.css` (root layout reads the **shared** theme server-side; client applies personal theme after `/api/settings`) |
| Widget layout | `board-widget-layout.ts` + store (household file / `board-widget-layout.users/<slug>.json`) + `GET/PUT /api/board/widgets` — order + enabled per wall vs personal Sign-In; presence IP maps stay household via `/api/presence/devices` (`presence-devices.json`; remaps legacy `people/*` / `local/*` keys onto `members/*`) |
| Chat sessions | One shared wall thread only (`BOARD_WALL_GOOGLE_EMAIL`, default `teslaziggy@gmail.com`) via `canPersistSharedChatSessions` + `getOrCreatePrimaryChatSession`; no session list/switcher UI; personal Sign-In uses `.context` |
| Logic | `src/lib/<integration>.ts` |
| HTTP | Thin `src/app/api/**/route.ts` |
| Secrets / tokens | Files under `getDataDir()` (`DATA_DIR` or `./data`) |
| Config flags | Aggregated in `GET /api/auth/status` |

**Snapshot vs control** for device integrations:

- Read: `GET /api/<name>` → `fetch*Snapshot()`
- Write: `POST /api/<name>/control` with `{ action }`
- Missing config → **501**; upstream failure → **502**; auth → **401**

Document new env vars in `.env.example`. OAuth redirects use `PUBLIC_APP_URL` via `src/lib/app-url.ts`.

## Board widget checklist

When adding or changing a right-column widget:

1. `<section className="rounded-xl border border-slate-800 bg-slate-900/60 …">`
2. Title row + optional collapsed icon (`WIDGET_TITLE_ICON`)
3. Refresh → `void fetchBoard()`; collapse → `toggleWidgetCollapse(key)`
4. Body: collapsed → null; `status === null` (auth status not ready) → null (Oneko boot cue); not configured → plain-language setup copy (no env KEY names on the family board); else live UI. Never treat missing status as “unconfigured”. Settings may still name server env vars for the operator.
5. Mutations use `busy` string keys (`"catlink-clean_now"`); disable + “Working…”; then `fetchBoard()`
6. Register key on `BOARD_WIDGET_KEYS` / `BOARD_WIDGET_META` in `board-widget-layout.ts`, `collapsedWidgets` defaults, and `widgetNodes` map
7. Wire fetch into `fetchBoard` (respect `AbortSignal`, 60s poll)

Design: slate-dark, dense home-display type, tabular nums. Widgets are interaction panels — keep chrome consistent with neighbors.

## Night mode (two different rules)

| Feature | Helper | Rule |
|---------|--------|------|
| Board greyscale | `isNightGreyscaleActive` / `isNightAt` | Settings pane schedule. Default starts at **max(sunset, 10pm)** and ends **min(sunrise, 7am)**. Sun times from another calendar day are ignored (clock fallback) so a UTC server cannot push night start to tomorrow's sunset. |
| Weather icons | `isNightForWeatherIcon` / `isNightForWeatherIconAt` | True **sunset → sunrise** (use `sunByDate` for hourly) |

Never conflate these.

## Calendar

- Weeks start **Monday** (`startOfWeekMonday` in `src/lib/calendar-layout.ts`)
- Default home view: `DEFAULT_HOME_CALENDAR_WEEKS = 3` via `defaultCalendarRangeKeys`
- Auto-advance current week when still on default weeks range (60s + visibility)
- Range keys are local `YYYY-MM-DD`; API `to` is exclusive via `rangeKeysToIso`
- **Display timezone** (`display-timezone.ts` + `useDisplayTimeZone` + `TimeZoneSwitch`): when the device is away from Pacific, the Clock, Settings, and new-event / edit dialogs show **My time** / **Pacific**. Default is the device zone. The choice is shared `localStorage` so those surfaces stay in sync. Calendar day keys, fetch range, and event forms follow the chosen display zone. Switching the zone remaps datetime-local values to the same instant. Google writes convert ISO instants to Pacific wall-clock plus `America/Los_Angeles`. Recurring series expand in Pacific. Board chat (`POST /api/agent/chat`) sends `displayTimeZone`; when that is not Pacific, unspecified event times mean that local zone. Slack and the wall stay Pacific via `calendar-time.ts` / `DEFAULT_TIMEZONE`.

## Weather

- Compact board widget: temp + condition + H/L/rain, `WeatherDayParts` (Morning/Afternoon/Night); no multi-day strip (the calendar already shows daily weather)
- `summarizeWeatherDayParts(hourlyNext18)` collapses hours into day parts; daily/hourly include optional `precipChance`
- Legacy chart: `WeatherHourlyChart` still available
- Open-Meteo, no API key; needs `WEATHER_LAT` / `WEATHER_LON`
- Daily calendar icons use `representativeDaytimeWeatherCode` (daytime hours), not Open-Meteo’s 24h max `weather_code` (overnight skew)
- Open-Meteo sunrise/sunset/hourly stamps are forecast-local with no offset (`2026-12-22T07:21`). Parse them with `instantFromNaiveLocal(..., weather.timezone)` before comparing to `Date.now()` or formatting in the display zone. `new Date(iso)` treats them as the browser zone and shows the wrong clock times when traveling.

## Integration hard rules

Read [integrations.md](integrations.md) before touching CatLink, Petlibro, Spotify, Hue, Nest, Google, or WikiLLM.

## WikiLLM (AI tab)

- Shell: `AppShell` tabs **Board** | **AI** (`?tab=ai`). Legacy `?tab=widgets` maps to Board. Do not fold AI UI into `Board.tsx`. Board may open the same `WikiLlm` as an overlay via AppShell nav **Ask** — still no WikiLlm import in `Board.tsx`. There is **no** floating bottom-right robot FAB (removed); entry points are the AI tab and Board nav Ask.
- Web chat (`DATA_DIR/agent-chat-sessions.json`, `/api/agent/sessions`) is **one wall / unlocked thread** (`BOARD_WALL_GOOGLE_EMAIL`, default `teslaziggy@gmail.com`) via `getOrCreatePrimaryChatSession`. No Sessions sidebar, session switcher, or New-chat chrome in WikiLLM. Personal Sign-In users get `chatSessionsEnabled: false` and rely on `.context` — do not persist their transcripts. Do **not** store transcripts in the GitHub wiki.
- AI tab is **one prompt** → `POST /api/agent/chat` → `runFamilyAgent` in `src/lib/agent.ts` (Gemini function calling). Add capabilities as tools there, not as new panels.
- **Mid-turn steer (web):** While the assistant is thinking, the prompt stays editable. Sending again (Enter / **Add**) merges the new text into the in-flight user turn, **aborts** the current `POST /api/agent/chat`, and retries once with the combined prompt — one model reply, not parallel turns. Status shows “Folding that into the reply…”. **Stop** / Escape cancels and restores the combined draft into the input. Do not spawn a second concurrent agent run from the web UI.
- Chat charts: tools return `charts`; agent always injects the same ` ```chart ` fences into `reply` (channel inferred). Prefer `combo` (bars + line) with `leftAxisLabel` / `rightAxisLabel` / `xAxisLabel`. AI tab: SVG via `renderChatChartSvg`. Slack: PNG upload (`files:write`) via `renderChatChartPng` + `uploadSlackFile` — needs bundled `public/fonts/DejaVuSans*.ttf` (Alpine has no system fonts; without them PNGs show bars/lines but blank labels).
- **Channel is inferred** at the entrypoint (`/api/agent/chat` → `board`, Slack bot → `slack`). Do not make the model or user pass channel on every turn.
- **Strava** is first-party per-user OAuth (`src/lib/strava.ts`, tools in `agent-strava-tools.ts`), not Strava’s official MCP (that’s for Claude/Cursor clients). Signed-in board uses `email:<google>` (aliases migrate legacy `slack:<userId>` / `board:<slug>` so OAuth is not re-linked). Slack still passes `slack:<userId>` (lookup follows aliases). Unlocked Settings → Integrations “Who am I?” still creates `board:<slug>`. Activity cache in `DATA_DIR/strava-activity-cache.json`: first sync pulls 30 days, later syncs only `after` the watermark; `strava_training_summary` synthesizes totals + Monday `byWeek` buckets. Built-in training skill is injected when Strava is configured; wiki page `skills/strava-training.md` is **auto-seeded** when wiki+Strava are both configured (`ensureStravaTrainingWikiSkill` — never overwrites).
- **Checklist lists (shopping / packing / trip prep):** todos support `kind=list` with nested line items (never one top-level todo per grocery/packing item). Built-in `skills/shopping-lists.md` (always injected) + wiki auto-seed via `ensureShoppingListsWikiSkill`. `add_todo` accepts `list` / `kind=list` / `items[]` / `shopping` + `url`; shopping defaults to list "Shopping" and may return Amazon chips; `update_todo` with `itemId` attaches links. Local retail near Santa Monica CA uses `search_web` / `fetch_url`. Template: `docs/wiki-skills/shopping-lists.md`.
- House overview: `house_dashboard` tool (`src/lib/house-dashboard.ts`) works from the AI tab chip **"House dashboard"** and Slack ("how's the house"). Returns panels + `quickActions` (web: tappable chips; Slack: reply-with list).
- Tools: calendar `find_events` / `create_event` / `update_event` / `delete_event` / `list_calendars` (via `src/lib/calendar.ts`). `create_event` accepts `repeat` (`daily`/`weekly`/`weekdays`/`monthly`/`yearly`), optional `interval`, weekly `byDay`, and `until` or `count` (RRULE in `calendar-recurrence.ts`; the new-event dialog uses the same fields). Other tools: todos (`src/lib/todos.ts` + `src/lib/todo-wiki-format.ts` → wiki `todos/list.md` when configured, else `DATA_DIR/todos.json`; supports `owner`, structured `YYYY-MM-DD` `dueDate`, `notes`, `url`, `delete_todo`; guarded by `src/lib/agent-todo-guard.ts` so `add_todo`/`delete_todo` only run when explicitly asked; interactive `TodoListView` pinned at the top of the Wiki tab), `scan_inbox`, `search_web`, `fetch_url` (SSRF-safe public URL → text for gym schedules / ICS / PDFs / static pages; `src/lib/fetch-url.ts` + `unpdf` via `src/lib/pdf-text.ts`), and wiki tools (`src/lib/agent-wiki-tools.ts`). Chat + Slack uploads accept PDFs (text extraction via `fileToAttachment`). Prefer `unpdf` over `pdf-parse` (the latter pulls `@napi-rs/canvas` and breaks Next standalone with DOM errors). Calendar + inbox tools only when Google is linked; wiki tools only when GitHub is configured. Prefer `fetch_url` over `search_web` when a skill already has a concrete URL.
- **Photo readings:** images are vision-read once at upload (`cacheImageReadings`, `src/lib/image-extractions.ts`; pure logic in `image-extraction-format.ts`) and the text is cached in `DATA_DIR/image-extractions.json` for 24h, scoped `board` or `slack:<conversationKey>`. Image bytes are never stored. After the upload turn the bytes are dropped and the reading text stands in; `correct_image_reading` (anyone in the chat) overwrites it and marks it corrected. Photos are for filling records only: the system prompt forbids quoting them, and `sanitizeTurnsForStorage` / Slack history replace the model reply to an image turn with a placeholder.
- **Write approval:** calendar + wiki mutations are staged (`src/lib/agent-pending-writes.ts`) until the family taps **Approve** / **Deny** in chat (`POST /api/agent/approve`) or uses the same buttons (or `approve`/`deny` text) in Slack. Exception: writes under `.context/<SlackUserId>/` apply immediately (silent Slack continuity). Reads and todos still run immediately.
- Agent times are local wall-clock with no offset. Slack and the wall use `DEFAULT_TIMEZONE` (Pacific). Board chat uses the client `displayTimeZone` when it is not Pacific, then `src/lib/calendar.ts` converts to Pacific wall-clock and attaches `timeZone`. Never hand the model UTC. New events default via `resolveDefaultCalendarId` (`GOOGLE_CALENDAR_ID`, else "berkeley", else primary) so they match the board.
- Gemini tool loops must pass model parts back verbatim (Gemini 4 `thoughtSignature`). Use `generateGeminiContent`, not `generateGeminiText`, for tools. Default model is `gemini-3.5-flash-lite`; resolve it with `resolveGeminiModel()` (Settings pane → `GEMINI_MODEL` → default), never read `GEMINI_MODEL` directly. Thinking level is also household Settings (`geminiThinkingLevel` → `GEMINI_THINKING_LEVEL` → API default); resolve it with `resolveGeminiThinkingLevel()`, clamp unsupported levels to the current model, and never send `thinkingLevel` to Gemini 2.x. Gemini 4-class request fields (`prefixMismatchBehavior`) are gated on `gemini-4*` ids and `gemini-helium`. Settings lists Helium in place of Hydrogen; a saved `gemini-4-hydrogen` choice maps to `gemini-helium`.
- Knowledge base: **private GitHub markdown only** (`WIKILM_GITHUB_*`) via `src/lib/wikilm-github.ts`. Never store wiki pages in `DATA_DIR`. Layout + template: `docs/WIKI.md`.
  - Prompt gets an **index** (`buildWikiIndex`, ~20k chars; packs path+title first by folder priority, then summaries/tags; skips `INDEX.md` and `.context/`), never page bodies; the model calls `search_wiki` / `read_wiki_page`. `searchPages` uses whole-token matching and soft path/title tags when front matter is thin.
  - Writes: `edit_wiki_section` (server-side append/replace on the latest version), `create_wiki_page` (template, refuses near-duplicates), `rewrite_wiki_page` (only after `read_wiki_page` in the same request; sha-checked), `move_wiki_page`, `delete_wiki_page`. Every write is a GitHub contents PUT/DELETE with the file `sha` → 409 on conflict.
  - Pure parsing/editing/search lives in `src/lib/wiki-format.ts` (no imports) with tests: `npm test`.
  - The AI tab has a **Chat | Wiki** switch (`WikiBrowser.tsx`): browse/search/edit/move/delete. It is the one deliberate exception to "tools, not panels". Desktop AI sub-tabs are **Chat / Todos / Wiki**; **Schedules** (morning brief + saved prompt checks) is a quieter header entry that replaces chat as a full pane (`?view=schedules`; legacy `?view=tools` aliases). Strava / Slack status / Install live in **Settings → Integrations**, not a Tools peer tab. Gmail **Scan inbox** is a Chat chip/header action.
- Gmail drop-box: `scan` extracts calendar events (tagged `extendedProperties.private.familyboardGmailId`) and returns `suggestedTodos` without auto-adding todos; `scan_to_todos` adds them only when explicitly requested, then applies `FamilyBoard/Processed` label. Optional `GMAIL_AUTO_SCAN_MINUTES` (never auto-adds todos).
- Slack: same agent via Socket Mode (`src/lib/slack.ts`, `slack-bot.ts`), started from `src/instrumentation.ts`. Answers DMs and channel @mentions (thread replies); open to the whole workspace. Setup + manifest: `docs/SLACK_SETUP.md`.
- **Personal context (Slack + board):** short Slack chat memory (`chat-memory.ts`, ~30 min / 12 turns) plus durable `.context/<SlackUserId>/` wiki folders (`src/lib/personal-context.ts`) — **one store**. Slack DMs use `preparePersonalContextForSlack`; signed-in board chat uses `preparePersonalContextForBoard` (Google email → people page `email:` + `slack: U…`). Hidden from Wiki browser / family index; turns inject a personal **index**; silent writes (no Approve) via `isSilentContextWrite`: create/edit only in the speaker's own folder, unless attachments / `fetch_url`/`search_web`/`scan_inbox`/`read_google_sheet` (except own `open-loops.md`). Cool/Thanks → `recordPraisedAnswerOnAck` on both channels. People pages need `email:` for board mapping. Shared wiki — not private; Layer B later.
- **Morning brief:** built-in Scheduled check (`kind: morning-brief`, id `morning-brief`) seeded from `DATA_DIR/daily-brief.json`. Editable in AI → Schedules (time, notes, web chat, Slack recipients). Runs via `tickAgentMonitors` → deterministic gather in `src/lib/daily-brief.ts` (calendar / weather / todos / house). Slack users auto-register on DM; `morning on` / `morning off`. Recipient picker uses wiki `people/*.md` frontmatter `slack: U…` plus registered subscribers. Legacy `GET/POST /api/daily-brief` still works; `tickDailyBrief` is a no-op to avoid double-sends. Env: `DAILY_BRIEF_*` in `.env.example`.
- **Scheduled checks (agent monitors):** `tickAgentMonitors` (`src/lib/agent-monitors.ts`). Schedules UI presets (7:00 morning, every morning, weekdays, …); stored as 5-field cron. A missed minute still runs once (`dueCronSlot`, 20h lookback, not before the check was created). Each run is one snapshot (a price check fetches the page and reports the price shown; it does not refuse because the price can change later). The reply always includes the result, including “nothing changed.” Agent prompts + persistent chat sessions and/or Slack DMs (`slackUserIds` per monitor; empty → wiki people with `slack:` plus registered subscribers). DMs go through `conversations.open` and post to the returned `D…` channel (a raw `U…` id lands in Slackbot, not this app). Picker names come from the wiki title, or Slack `users.list` when the label is only a member id. No recipients is `no_slack_recipients` on the row, not a silent success. Store in `DATA_DIR/agent-monitors.json`. `GET/POST /api/agent/monitors` (+ `[id]` PATCH/DELETE/run). Kill-switch: `AGENT_MONITORS_ENABLED`. Presets + cron helpers in `src/lib/cron.ts`.
- Re-link Google after enabling Gmail API / new OAuth scopes.

**CatLink (highest footgun density):**

- Scooper SE / `LITTER_BOX_599` → **`litterbox`** APIs, not classic `token/device/*`
- Buttons match the app: Clean, Refill, Change bag, Reset — not child-lock/odor/light
- Change bag: `replaceGarbageBagCmd` `enable: "1"`; **Reset: same endpoint `enable: "0"`** (not `consumableReset`)
- Stats: cat weight + pee + poop from pet health APIs; waste bin from `garbage_tobe_full`
- Phone: `parsePhoneInput()` strips country code; password ≤ 16 chars; password login only

## Overview page (keep it current)

`docs/familyboard-how-it-works.md` is the owner-facing overview (widgets, agent tools, approvals, memory/privacy, scheduler, limits, idea starters). The repo file is the source of truth; the family wiki copy `familyboard/how-it-works.md` is published from it with `npm run docs:sync-wiki` (needs `WIKILM_GITHUB_TOKEN`; `-- --dry-run` previews). Any PR that adds, removes, or changes a widget, agent tool, approval behavior, memory/privacy behavior, integration, or scheduler feature must update that file in the same PR (plus Idea starters / Known gaps if affected) and bump the `Last reviewed` date. Never edit the wiki copy directly.

## Workflow for new features

```
1. Find the closest existing widget/integration and copy its shape
2. Put cloud/device logic in src/lib; keep route.ts thin
3. Expose configured/linked on /api/auth/status
4. Add Board UI with collapse + busy + fetchBoard
5. Update .env.example
6. npm run build
7. Update docs/familyboard-how-it-works.md (see Overview page above)
```

## Anti-patterns

- Inventing a CatLink companion proxy (`CATLINK_API_BASE_URL`) — talk to CatLink cloud directly
- Sunday week starts
- Using greyscale night timing for weather moon icons
- Putting tokens in env instead of `DATA_DIR` session files (except bootstrap secrets)
- Expanding `Board.tsx` with one-off styles that break the slate widget chrome
- Committing without being asked; pushing without being asked
