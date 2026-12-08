---
title: How FamilyBoard and its assistant work
summary: Plain-language tour of the FamilyBoard dashboard and the AI assistant (tools, approvals, memory, scheduler), its current limits, and a list of idea starters.
tags: [familyboard, assistant, overview, ideas]
updated: 2026-12-07
last_reviewed: 2026-12-07
---

# How FamilyBoard and its assistant work

**Last reviewed: 2026-12-07** (against the code at that date; includes a cute **Oneko loading cue** on Board polls — soft centered “Loading board…” on empty first paint, then a non-blocking corner “Updating…” badge once the shell has painted, with a short show-delay + min-visible so fast polls do not flicker; reuses `/oneko.gif` without touching the free-roaming Oneko park/idle RAF — plus Nest **presence heat** override detection that ignores post-apply SDM lag / Eco / same-heat HEATCOOL churn so “on hold” only trips on real manual setpoint changes, plus presence-heat rules visible on the Indoor widget with **Add to chat** — clips daytime who→temp buckets, Pacific night home/empty temps, quiet period, and override pause into the AI composer as a Heat rules chip so you can ask e.g. “make night empty 58”; agent tool `nest_presence_heat` reads/sets those rules — plus optional Nest **presence heat** from Who’s Home — daytime occupancy buckets plus Pacific night **10:30pm–6:30am** with anyone-home **64°F** / empty **60°F**, 15 min quiet period then auto-apply, soft band 55–72°F, 60 min manual override pause, off by default — plus **Add to chat** on calendar event detail — clips title, when, calendar, eventId/calendarId, link, and Pacific wall-clock times into the AI composer as an Event chip (desktop Ask overlay / phone AI tab), same attachment path as wiki/skill clips — plus calendar grid paint wins after the #172 poll-coalesce pass — single-pass day bucketing, cached timed-label Intl, memoized day cells / weather icons, weather widget’s own minute clock, isolated night greyscale — plus the dedicated Widgets expand page listing the full catalog (Board column still respects hide/Arrange), Who’s-home IP maps staying identical for wall and every personal Sign-In via household `presence-devices.json` (legacy `people/*`/`local/*` keys plus nicknames like `(Caro)` remap onto `members/*`; literal wiki `- **Name**: …` placeholders are filtered out of Settings), Spotify refresh `invalid_grant` unlinking so the board shows **Link Spotify** again (and Web Player `streaming`-scope re-link), named **checklist lists** on Todos (`kind=list` with nested line items for shopping / packing / trip prep — one-tap item check-off; chores and whole lists still confirm before Complete; compact UI with Tips + long sublists collapsed by default; no Markdown / path breadcrumb chrome; same full-height shell as Calendar / AI Chat; legacy comma-note shopping rows heal into real checklist items), Todos assignees from wiki `people/members.md` only — multi-select household people, not cats or folder pages — plus a confirm step before marking a chore/list complete; human wiki approval labels on the in-chat Review card (no sticky Approve banner), structured board observability — greppable `[fb-obs]` API/Board-poll timings plus attributable `[fb-ux]` behavior events (signed-in allowlist email + `wall`/`member`/`anon` role + `wall`/`phone`/`desktop` platform) for tabs, Settings, chat sends, widget actions, and Sign-In on TrueNAS/Docker stdout, plus a Sign-In–gated scrubbed ring buffer (`GET /api/obs/recent` / agent tool `board_observability_logs`: role+platform+`actorHash` only, no emails/names/chat/tokens — `docs/observability.md`; optional `BOARD_OBS` / `BOARD_OBS_SLOW_MS` / `BOARD_UX` / `BOARD_OBS_BUFFER`) — parallel Board widget polls so Hue/CatLink slowness cannot starve Spotify/Petlibro/Nest, browser/PWA Back restoring prior Board/AI/phone destinations via History API `pushState` without re-triggering Google Sign-In, Google Sign-In–only unlock with no shared passphrase, AI-first mobile bottom nav and Slack-like web chat typography with 👀-while-working and phone keyboard dismiss after send, parked inactive Board/AI trees for faster Board↔AI switches on desktop and phone, wall Board polls that pause when the tab/screen is hidden and skip disabled widgets (Spotify idles at a slower cadence; clock ticks per minute; Oneko parks its frame loop while sleeping), personal `.context` on the board when a people page has matching `email:` + `slack: U…` (Settings shows Slack↔Google link status), signed-in Strava / tool actor keys as `email:…` with aliases from legacy `slack:U…` / `board:<member>` so OAuth is not re-linked, one shared wall chat thread for `teslaziggy@gmail.com` (no session list/switcher/New-chat chrome), Settings split into personal/wall look (theme, night, widgets) vs household-shared Gemini + Who’s-home IP maps, Settings as a top-nav full pane, public FamilyBoard landing / privacy / terms / FamilyBoard cat-and-gear logo for Google branding, locked `/` → `/familyboard`, ungated Google Search Console HTML verification at `/google58e5344c7c1b7fdc.html`, a first-class **Todos** entry on desktop AI tabs plus tappable wiki shopping checklists, and web chat **Skill** name tags on assistant turns when a wiki skill or built-in skill tool ran — tap to clip into chat for agent updates, not hand-edit). Source of truth is `docs/familyboard-how-it-works.md` in the FamilyBoard repo; the wiki copy at `familyboard/how-it-works.md` is published from it, so edit the repo file, not the wiki page.

Written so Caroline can skim it and brainstorm what to build next. Snapshot of the code as of early December 2026. If something here disagrees with the app, the app wins.

## 1. What FamilyBoard is

FamilyBoard is a web app that runs at home (on the TrueNAS server) and shows on a wall display, tablet, or phone (including as an installable home-screen PWA). On desktop and wall displays it has two tabs:

- **Board**: the live dashboard (calendar plus a column of widgets).
- **AI**: the assistant chat, a first-class **Todos** checklist, the family wiki browser, and a Tools area (desktop AI sub-tabs: Chat / Todos / Wiki / Tools).

On phones, FamilyBoard adapts into a dedicated mobile app shell with a thumb-reachable **bottom tab bar** (**AI**, **Calendar**, **Home**, **Todos**, and **Wiki** — Assistant first; phones default to the AI tab on first visit), Slack-like chat typography and composer, a scrollable **Agenda** view with a horizontal day strip (with a toggle back to the 3-week grid), master-detail wiki navigation, bottom-sheet modals, safe-area support, and an **Install on phone** option in **Settings** and **AI → Tools** (standard install prompt on Android/Chrome, plus "Add to Home Screen" instructions on iOS Safari) with home-screen shortcuts and an offline fallback screen. Tabs stay in one SPA: shell switches use the History API (`pushState` / `popstate` on `?tab=` / `?mobile=` / `?view=`) so browser and PWA **Back** restore the prior screen without a full Next.js navigation (which can re-trigger LAN HTTPS cert interstitials). Unlock starts Google Sign-In with `location.replace`, and a still-valid session skips restarting OAuth if Back somehow hits `/api/auth/google/signin`. On desktop (Board | AI) and phone (bottom bar), inactive Board / AI trees stay mounted for instant return but are **parked** (no DOM, polls paused) so a tab flip does not reconcile both megatrees at once.

An optional unlock gate can protect it if it is reachable from the internet (PWA icons, manifest, and service worker stay reachable so home-screen installs still work). Unlock is **Google Sign-In only** for allowlisted family emails (phones, personal PWA installs, and the shared wall-screen Google account such as `teslaziggy@gmail.com`). There is no shared passphrase. Sign-In is a separate session from household **Link Google** (calendar / Gmail / Nest). An empty Sign-In allowlist leaves Sign-In off (board unlocked for local/dev). **Settings → Sign out** clears this device’s Google Sign-In unlock and returns to `/unlock` so you can retest (it does not unlink household Google). Slack stays fully available; phone push notifications are not built yet.

**Public branding pages** (no unlock): `/familyboard` (and `/about`) describe the family project and link privacy/terms; the FamilyBoard logo (white cat with climbing / water-polo gear) is at `/familyboard/logo.png`. Google Search Console’s HTML verification file is also ungated at `/google58e5344c7c1b7fdc.html` (exact root path Google asked for). When the board is locked, visiting `/` redirects to that landing instead of straight to `/unlock` (so Google’s homepage URL check can succeed). “Open the board” on the landing goes to `/unlock`.

### Board widgets

| Widget | What it does |
|---|---|
| **Calendar** | Main area. Google Calendar, weeks start Monday, shows 3 weeks by default and moves forward on its own. Shows daily weather icons. Opening an event has **Add to chat** — clips title, time, calendar, and ids into the AI composer (desktop Ask overlay / phone AI tab) so you can ask to reschedule, edit, or cancel. |
| **Clock** | Time (with a short zone label like PST or CET). At home it follows Pacific; away from Pacific it follows the device zone, unless Settings forces Pacific for family planning. The board turns greyscale on the night-mode schedule in Settings. The default is 10pm or sunset, whichever is later, until 7am or sunrise, whichever is earlier. |
| **Weather** | Now, high/low, rain chance, and morning / afternoon / night summary. Free Open-Meteo data, no account. |
| **Who's home** | Family members mapped to reserved phone IPs in Settings; FamilyBoard probes those IPs on the home LAN (same path as Hue). Shows Home / Away (with a short away delay so sleeping phones do not flicker). |
| **Indoor (Nest)** | Thermostat readings with indoor temperature and humidity charts, and controls. Optional **presence heat**: after Who’s Home stays in one intent for 15 minutes, FamilyBoard auto-sets Nest heat. Daytime defaults: away 62°F, Hugo 66°F, Caroline 68°F, both parents 67°F, kid(s) 70°F. Night (**10:30pm–6:30am Pacific**) overrides that table with a simple split — anyone home **64°F**, empty **60°F** (soft band 55–72°F). Off until you turn it on in the Indoor status row; a real manual Nest/board/agent setpoint change pauses it for a true **60 minutes** (not extended by status-poll lag or Eco/range churn after our own writes). The Indoor status card shows the **active rules** (day buckets, night home/empty, quiet period, override pause) plus **Add to chat** — clips those rules into the AI composer (same path as calendar) so you can ask e.g. “make night empty 58” via `nest_presence_heat`. Uses Google Nest. Needs a one-time Google Device Access setup. |
| **Hue** | Philips Hue lights on the home network. Scenes: bright, relax, focus, nightlight. Remembers the bridge IP and rediscovers it after a power outage (Find bridge); press the bridge link button only when pairing is needed again. |
| **Spotify** | Now playing, devices, play/pause/skip/volume, and a built-in web player. Needs Spotify Premium. |
| **Catlink** | Litter box: Clean, Refill, Change bag, Reset; cat weight, pee and poop counts today; red blinking alert when the waste bin is full. |
| **Petlibro** | Cat feeder and water fountain: portions eaten, water drunk, food and water level. Feeds long-term diet history. |
Widgets can be collapsed, reordered, hidden, or expanded to full size. The Board column only shows widgets you leave enabled; the dedicated **Widgets** expand page lists the **full catalog** (including ones hidden on the Board) so you can still open every panel. **Settings** is not a widget: open it from the **gear** in the top nav (full pane). It is split into **Your settings** / **Wall display settings** (colour theme, night mode schedule, optional Pacific clock when away from home) and **Household settings** (Gemini model + Who’s-home phone IPs from wiki `people/members.md`). Install the app on your phone and **Sign out** of the board unlock session live further down (back to `/unlock`). Reorder or hide widgets with **Arrange** on the Home column. The shared wall account (`teslaziggy@gmail.com`) keeps **one** shared AI chat thread (no session list or switcher) and writes wall theme/night/widget defaults plus household Gemini. Other signed-in people get their own theme, night mode, and widget layout (seeded from the wall once); Gemini and Who’s-home person↔IP maps stay on household files (`board-settings.json`, `presence-devices.json`) so opening Settings as another person does not drop them. Personal AI continuity is short in-tab history plus `.context`, not a browsable session list.

### Other places

- **Gmail**: there is no inbox widget. Instead there is a "drop-box" inbox: forward an email (a school notice, an invitation) to the linked Gmail account, then "Scan inbox" (button, assistant request, or an optional timer). It extracts calendar events and lists suggested tasks (never auto-adding todos unless asked) and labels the email as processed.
- **Todos** (AI → Todos on desktop/wall, or the phone bottom-bar **Todos** tab / PWA shortcut): interactive family checklist — **chores** (confirm → Complete) and **named checklist lists** (shopping, packing, trip prep) with nested line items you check off in one tap; long lists stay collapsed until expanded; Tips help is collapsed by default; add with assignees (from wiki `people/members.md`), due date, and optional links on items; filter by assignee; edit or delete. No raw-Markdown button or `todos/list.md` path chrome on the checklist. The checklist uses the same full-height shell as Calendar and AI Chat (no inset wiki card). Legacy shopping rows that stuffed comma items into notes heal into real checklist items on load. Phone Todos opens the checklist directly (not only the wiki folder list). See section 2.
- **Wiki browser** (AI → Wiki): browse, search, edit, move and delete the family's notes. Shopping / packing pages with `- [ ]` items show **tappable** checkboxes (sections that already have a list auto-expand). Opening **Todos** hides the wiki folder sidebar and the inset page card so the checklist fills the shell like Chat; the sidebar pin still opens the same shared list.
- **Strava**: each family member links their own account. On the web, a signed-in Google email is the Strava key (`email:you@gmail.com`); older `slack:U…` or Tools `board:name` links are aliased onto that email when the people page has matching `email:` + `slack: U…` (same join as personal memory), so you usually do not re-authorize. Slack “link strava” prefers that email key when the people page is dual-linked. The Tools “Who am I?” picker is only for unlocked boards without Sign-In.

## 2. How the assistant works

### Where it runs

- **Web**: the AI tab (and an "Ask" overlay opened from the Board). One prompt box. The shared wall account (`teslaziggy@gmail.com` by default) keeps many saved conversations; other signed-in people use a single ephemeral chat and personal `.context` memory instead. If you send another message while it is thinking, it folds the new text into the same question and answers once. While it works, the board puts 👀 on your question (same cue as Slack) and clears it when the reply lands; on phones the soft keyboard dismisses after send and does not pop open from quick-prompt chips.
- **Slack**: the same assistant answers DMs and @mentions, replies in threads, and sends scheduled messages. It adds 👀 while working and removes it when the answer is posted. It is open to the whole family Slack workspace. It connects outward to Slack, so the board does not have to be exposed.

Same brain, same tools, same wiki in both places.

### The model

Google **Gemini**, via an API key. Default is the cheapest, **Gemini 3.5 Flash-Lite**. Settings (top-nav gear) can switch to 3.6 Flash, 3.8 Flash, Gemini 4 Hydrogen (most capable, most expensive) or the legacy 2.5 Flash. The Settings choice beats the environment variable, which beats the default. The assistant works by "function calling": the model decides which tool to call, the server runs it, and the result goes back to the model, repeating until it can answer.

Built-in rules: only state facts from tool results, attached files or wiki pages it actually read; say "I couldn't find it" instead of guessing; the latest message is the task, and earlier messages are only background. A soft acknowledgment like “Cool” or “Thanks” stays on the last subject with a brief reply — the server blocks tools for that turn and does not inject personal open-loops, so an older calendar item cannot jump back in. The same Cool/Thanks also records a short personal “worked well” gist for **future** turns (below). Asking “what do you know about me” (or similar profile / personal-context summaries) gets durable personal facts only: the server strips open-loops from that turn’s personal index, blocks calendar lookups and open-loops reads, and the prompt forbids brunch-style leftovers or “if you meant the screenshot” hedges. Open loops still surface when someone asks about tasks, plans, or what’s coming up. The server rejects a wiki write that is about a different topic than the latest message. For a vague follow-up like “update wiki” or “save that”, or a short continuation like “Both” that keeps the same thread subject, it checks the write against the recent conversation instead. If a wiki write is blocked or fails, the reply ends with a plain “Not saved” note.

### Tools it has

| Group | Tools | Available when |
|---|---|---|
| Calendar | list calendars, find / create / update / delete events. New events can repeat daily, weekly, on weekdays, monthly, or yearly | Google linked |
| Inbox | scan the Gmail drop-box for calendar events and suggested tasks (adds todos only if explicitly asked) | Google linked |
| Google Sheets | read a spreadsheet (shared link) | Google linked with Sheets access |
| To-dos | chores and **named checklist lists** (`kind=list` with nested line items for shopping / packing / trip prep); filter by assignee; add, update, complete, delete — with one or more **owners** (comma-separated; household people from `people/members.md`) and structured **due date** (`YYYY-MM-DD`). Only added or deleted when explicitly asked; shopping line items can carry a link (suggests an Amazon search link if none given). Chores and whole lists confirm before completing; list **items** check off in one tap (long lists collapse by default; Tips help is collapsed until opened) | always; stored in the wiki at `todos/list.md` when the wiki is on (interactive checklist via AI → Todos / phone Todos); wiki shopping pages with GFM task lists are also checkable in the Wiki browser |
| Wiki | search, read, create page, edit a section, rewrite page, move, delete, save as a reusable skill | wiki configured |
| Web | `search_web` (Google Search through Gemini) and `fetch_url` (read any public page, calendar feed or PDF, safely) | always |
| House | "house dashboard" overview: who's home, lights, climate, litter, feeders, music, with tappable follow-up actions | devices linked / presence mapped |
| Lights | list lights, control lights by room | Hue paired |
| Music | Spotify: play/pause/next, play an album, play a mood (searches playlists) | Spotify linked, needs an active speaker |
| Litter box | Catlink: clean, refill, change bag, reset | Catlink linked |
| Pet diet | `petlibro_consumption`: today plus history of food, water and weight, with charts | Petlibro linked |
| Training | Strava athlete, recent activities, training summary | Strava linked |
| Photos | `correct_image_reading`: fix what the assistant read from a photo | after an image upload |
| Charts | tools can return charts; shown in the web chat, as PNG pictures in Slack | always |

You can also attach PDFs and photos in chat or Slack. The same composer chips are used when you **Add to chat** from a calendar event detail (Event chip with title/time/calendar/ids) or from a wiki page/section.

**Skills** are reusable how-tos saved as wiki pages under `skills/` (for example shopping lists, Strava training). The assistant can save a conversation as a skill ("do this again next week with new data") and scheduled checks can run a skill. On the **web chat**, when a turn uses a skill (reads a `skills/…` page, or runs a built-in skill tool such as house dashboard / Strava training / cat diet / shopping list add), the reply shows a compact emerald **Skill** name tag — same shape as the File / Sheet / Photo / Event attachment chips — so you can see which skill ran (trust signal, not a step-by-step rundown). Tap a tag to **clip that skill into the composer** (same attachment path as wiki “Add to chat”); then ask the assistant to update it in conversation rather than hand-editing the wiki page. Those tags are stored with wall chat sessions.

### Approval flow: what asks first, what runs silently

**Needs Approve / Deny (tap in chat, or the buttons or typing "approve" / "deny" in Slack):**

- Creating, changing or deleting calendar events.
- Any change to the shared family wiki: create page, edit section, rewrite, move, delete, save skill.

The review card (and Slack “Review before writing” block) uses plain labels such as **Add “vinyl turntable” to “Rose's Wishlist”**, not raw “Replace section on path” jargon. On the web chat, Approve / Deny live only on that in-chat card (no sticky bottom banner).

A pending request expires after 30 minutes. On Slack, the message switches to Applying… or Denying… as soon as you tap, then to Approved, Denied, or the error. It should not stay grey.

**Runs immediately:**

- All reading (calendar, wiki, web, sheets, inbox, device status).
- To-do add / update / complete / delete (server blocks unrequested adds and deletes unless you asked).
- Device actions: lights, Spotify, litter box.
- Scheduled checks and the morning brief.
- Notes in your own personal `.context` folder (below), with exceptions.

### Sessions and memory

There are four layers:

1. **Web chat history (wall / unlocked only)**: one shared conversation on the server for the wall Google account (or when Sign-In is off). Scheduled checks that deliver to web append to that same thread. There is no session sidebar, switcher, or “New chat” on desktop or phone — wall chat is one stream. Personal Sign-In users do not persist that wall thread; continuity is short in-tab history plus `.context`. Not put in the wiki.
2. **Slack short-term memory**: roughly the last 12 turns, forgotten after about 30 minutes of quiet, per DM or channel thread.
3. **Personal context (Slack + signed-in board)**: durable notes in the hidden wiki folder `.context/<SlackUserId>/` — one store for both channels. When someone first DMs the bot (or chats on the board after Google Sign-In maps to them), it creates a profile, an `open-loops.md` (things still pending), and `pets.md` / `strava.md` when relevant. Mapping for the board: a `people/` page must include both `email: you@gmail.com` (matching Sign-In) and `slack: U…`. Each turn, the assistant sees an index of that person's pages, reads the relevant ones, and quietly writes back new durable facts (a trip, a hike, a preference, tires, a work item) without being told to "remember". A longer note about what you just said is kept. A note about an older subject is skipped. Facts look like `- Prefers miles · created: 2026-01-15 · updated: 2026-03-01 · weight: 3`. Each fact stays fresh for **30 days times its weight** (weight 1 to 5, bumped when it comes up again). Stale facts are still listed, but the assistant must confirm or drop them before using them. On a “what do you know about me” style ask, open-loops are left out of that index so pending tasks and calendar leftovers do not get listed as personal facts. Silent writes only apply to the speaker's own folder, and fall back to Approve if the message had a photo or file, or used the web, inbox or sheets that turn. Updating that person's own `open-loops.md` Active list does not: that page saves immediately even then. Separately, when someone says **Cool** / **Thanks** / **Got it** after a real answer (Slack or board), the **server** (not the model) appends a short personal fact on `praised-answers.md` like `- Worked well: <ask gist> → <reply gist> · created: … · updated: … · weight: 1`, using the same weight/TTL. That write does not use tools and does not inject open-loops on the Cool turn itself — learning is for later similar questions for that same person only (not family-wide).
4. **The family wiki as shared memory**: a folder of markdown pages in a private GitHub repo (`people/`, `house/`, `recipes/`, `school/`, `health/`, `travel/`, `notes/`, `todos/`, `skills/`). Pages have a short front-matter header (title, summary, tags, last updated). On each turn the assistant gets a **live index** built from every shared markdown page (not from `INDEX.md`): path, title, summary, and tags. The index prefers people/house/todos/travel pages when the character budget is tight, and still lists every page at least as path + title when possible. `search_wiki` full-text searches the same pages (token match on titles, tags, path, headings, and body) and still finds pages with thin or missing front matter by using path/title words as soft tags. Personal `.context/` folders stay out of this shared index. The assistant reads page text only when needed. Every save is a GitHub commit, so history and undo are in GitHub. Edits that clash with someone else's change are refused instead of overwriting.

### Scheduler and morning brief

- **Scheduled checks**: saved prompts that run on a repeating schedule (for example every morning, weekdays, a certain time). They are managed in AI, Tools, Scheduled checks. Each run is one snapshot, for example fetch a page and report the price shown. The reply always says what it found, including "nothing changed". Results go to a web chat and / or Slack DMs. A missed run still fires once when the server comes back.
- **Morning brief**: a built-in scheduled check that gathers calendar, weather, to-dos and house status and sends them to chosen people. People subscribe by DMing the bot (`morning on` / `morning off`). The recipient list can also come from wiki `people/` pages that have a Slack ID.
- **Price and web tracking** is just a scheduled check whose prompt says "look at this page / search this and tell me the price".

### Photos and files

When you upload a photo, the assistant reads it once and stores only the **text it read**, for **24 hours**. The picture itself is never kept. After that turn, the text stands in for the photo, and anyone in the chat can correct it. Photos are meant for filling in records (an event flyer, a school sheet), and the assistant is told not to quote them back. In stored history the reply to a photo turn is replaced with a placeholder. PDFs are turned into text on upload.

### Privacy: current state

- Today everything lives in **one shared private GitHub wiki** and is readable by whoever holds the access token, and by the AI service (Gemini) when it is used. Do not store card numbers or similar.
- The hidden `.context/<SlackUserId>/` folders are hidden from the wiki browser and each person's Slack turns can only read their own folder, but they are **not truly private**: they sit in the same repo.
- **Planned ("Layer B")**: a separate private GitHub repo per person for personal context. Not built yet.
- Slack is open to the whole workspace. The board can be locked with Google Sign-In for allowlisted emails only (no shared passphrase).
- Device passwords and login tokens are stored on the server's data disk, not in the wiki. Google Sign-In sessions are stored separately from household Google calendar tokens.
- **Public policy pages** (no unlock required) for Google OAuth consent: [Privacy](/familyboard/privacy) and [Terms](/familyboard/terms) on the board host. Short household wording, not a commercial product. Preferred long-term host is `lutin.org` GitHub Pages when that repo can be updated.

## 3. Current limits and known gaps

- **Gemini only**; the default model is the small one, so complex multi-step requests can miss. The bigger models cost more.
- **Approve step is shared**: anyone in the chat or Slack can approve a calendar or wiki change. There is no "only Caroline can approve".
- **No true private memory** yet (Layer B above). Personal notes are shared-repo storage.
- **Personal memory needs a people-page map.** Board chat reuses the same `.context/<SlackUserId>/` folders when the signed-in Google email matches `email:` on a people page that also has `slack: U…`. Without that frontmatter, web chat has no personal folder (Slack DMs still seed by Slack id alone). Settings shows the link status for the signed-in person and lists people pages missing `email:` or `slack:`.
- **No Web Push yet.** Morning brief and Approvals still rely on Slack (or an open chat) for phone nudges when the PWA is closed. Do not drop Slack until push works on family phones (web identity can still move to Google email keys meanwhile).
- **Strava web keys are email-canonical; Slack ids remain.** Signed-in board chat uses `email:…` and migrates legacy `slack:` / `board:` rows via the people-page dual-link (fresh wiki read). Unlocked displays without Sign-In can still type a board member name under AI → Tools; signed-in chat no longer sends that picker.
- **Cool/Thanks learning is personal and polite-noise tolerant:** a soft closer can still store a “worked well” gist even when it was only politeness; it never teaches the whole family from one person’s Cool.
- **One snapshot, not a live watcher**: scheduled checks run at set times; there is no "tell me the moment X changes".
- **Limited alerting**: the board shows the full waste-bin alert, but the assistant does not proactively message about devices (low food, bin full, thermostat out of range) unless a scheduled check asks it to.
- **Gmail is read-only**: it can extract events and suggested tasks from forwarded mail, but cannot reply or send. No Gmail inbox widget.
- **No two-way grocery or ordering**: shopping / packing line items can carry links, not purchases.
- **Music**: needs an active Spotify speaker and Premium; mood search uses playlist search, so Spotify's own curated playlists may not show up. A dead refresh token (revoked app access / rotated Spotify secret) now clears the household link and shows **Link Spotify** again (same idea as Google `invalid_grant`) instead of an empty now-playing panel; the in-board Web Player also needs the `streaming` scope — re-link if that amber notice appears.
- **Device clouds are unofficial**: Catlink and Petlibro use the apps' private APIs and can break when the vendor changes them. Only one Catlink phone-app login at a time. Petlibro needs an email and password account.
- **Photos are short-lived**: the reading is kept 24 hours and the original is never kept, so you cannot ask about an old photo tomorrow.
- **Web search** is only as good as Google Search grounding; local store stock and prices are often not found.
- **Wiki limits**: pages are text only (no images); folders up to three levels deep; the assistant sees a live path/title/summary/tags index until it opens a page. Thin front matter is less harmful than before (search uses path/title tokens), but a clear summary and tags still help ranking and the human INDEX.
- **Slack-first scheduling**: Slack DMs need people to have messaged the bot (or have a Slack ID on a `people/` page).
- **Reading chats**: web conversations are not searchable by the assistant, and are not in the wiki.
- **One day of a repeating event**: the board and the assistant can create a series. Changing or deleting a single day does not change the rest of the series.
- **Who's home is LAN Wi‑Fi, not room sensors**: phone IPs are mapped in Settings and probed by the board itself (`docs/presence-wifi.md`). Sleeping phones and Private Wi‑Fi Address can look "away" until the debounce window or the reservation is fixed. Not room-level presence. **Presence heat** (optional, off by default) waits 15 minutes in a Who’s-home occupancy bucket before auto-setting Nest heat — phone sleep flaps and short door runs should not thrash the HVAC, but a dead phone battery can still look like “away” and eventually lower heat after the quiet period.
- **Presence heat is Nest-only and heat-season**: no desk heaters / Govee, no cool or heat·cool *rules* yet, and calendar WFH is not a signal. Soft band is 55–72°F for automation; Eco mode on the thermostat is never cleared automatically (Eco skips apply and does not start the manual-pause timer). A Nest schedule that changes the heat setpoint still counts as an override pause. Night uses only home-vs-empty (not the daytime Hugo/Caroline/kids table); Master’s “6.30p” end is **6:30am** Pacific. The Indoor card shows the current rules and can **Add to chat** for plain-language tweaks (`nest_presence_heat`); there is still no full Settings editor for every knob on the board face.
- **Display timezone is per browser**: the Pacific stick-toggle lives in that device’s local storage. New calendar events still save in Pacific wall-clock for the family calendar.
- **Tab switches are History API, not Next routes** (desktop Board|AI, desktop AI sub-tabs, and phone bottom bar push `?tab=` / `?mobile=` / `?view=`). Calendar↔Home on phones still re-renders the Board tree (both panes live in one component). Settings / Ask overlays are not separate history entries yet. Further split of calendar vs widgets would help if that hop still feels slow after parking.
- **Wall / Pi displays still share one Board megatree**: polls and the desktop Oneko sprite are cheaper now (hidden-tab pause, disabled-widget skip on the Board column, minute clock, parked idle RAF, Oneko only on the Board tab and no wander until a real pointer move). Slow Board polls also show an honest Oneko loading cue (centered on empty first paint; corner badge once content exists) so a Pi wall refresh feels intentional instead of frozen — the cue is `pointer-events-none` and dismisses when the poll finishes. Calendar plus enabled widget API polls run in parallel so a slow Hue rediscovery or CatLink login cannot starve Spotify / Petlibro / Nest (or the calendar) on the same refresh. Client-side, Hue/CatLink/Nest/Petlibro/Presence results from one poll apply in a single React commit (with equality skips) so the memoized calendar grid is not re-filtered once per widget finish; unchanged calendar/weather payloads keep their previous array/object identity. A second client pass makes the grid paint cheaper: events are bucketed in one pass (not once per day cell), timed labels reuse a cached `Intl` formatter, day cells and weather icons are memoized, double-click create uses event delegation, CSS `contain` keeps day layout local, night greyscale is an isolated paint layer, the weather widget owns its own minute clock (so the calendar does not re-reconcile every 60s), and location-weather merges skip unchanged places. The Today strip is derived from the already-fetched multi-week calendar range on the home view (no second Google `events.today` round-trip); Google access tokens are reused until near expiry and calendar event lists cache briefly between polls. Expanding the dedicated Widgets page still lists and polls the full catalog (including ones hidden on the Board). A dense calendar + every enabled widget still lives in one Board component — further split of calendar vs widgets (own state/fetch) would help if the pane still feels heavy after these paint wins. Hiding unused widgets on the wall account still helps the Board column. Slow or failed widget/API polls leave greppable `[fb-obs]` timings, and tab/Settings/chat/widget/Sign-In actions leave attributable `[fb-ux]` lines with allowlist email + platform on stdout (`docs/observability.md`); Cursor/chat can pull the same window via a scrubbed ring buffer (hashed actors, no raw emails) so optimization does not depend on SSH docker logs alone.
- **OAuth / branding host**: about, privacy, terms, and the FamilyBoard logo are served ungated on `app.lutin.org/familyboard/…` (and `/about`) for Google Console; locked `/` redirects there. Search Console HTML verification is served ungated at `/google58e5344c7c1b7fdc.html` — after deploy, re-upload the logo and click Verify in Search Console / Cloud Console if the review UI asks. Moving the canonical branding copy to `lutin.org` GitHub Pages is still pending push access to that repo.


- Todo assignees come from wiki `people/members.md` only. Topic pages under `people/` (relationships, pets) are not in the picker; keep the roster bullets as people.
## 4. Idea starters

Each line: the idea, then **Builds on** (what exists) and **Needs** (what to build).

### Ops and reliability

- **Wall health digest**: a daily Slack/DM or Tools row summarizing yesterday’s slowest `[fb-obs]` widget routes (Hue rediscoveries, Petlibro timeouts) and busiest `[fb-ux]` actions (tab flips, chat sends). **Builds on:** board observability + scrubbed in-process / `DATA_DIR` ring buffer + `board_observability_logs` (`docs/observability.md`). **Needs:** a scheduled check that summarizes the buffer; decide multi-day retention on the Pi.

### Kids and school

1. **School paper to calendar**: snap a photo of the school flyer or newsletter, event goes on the calendar after one Approve. **Builds on:** photo reading, calendar tools, Approve flow. **Needs:** a school-specific skill page; maybe a standing "who is this for" question.
2. **Weekly school brief**: Sunday evening message with each kid's week, what to bring, early-release days. **Builds on:** scheduled checks, morning brief, `school/` wiki pages. **Needs:** a skill that reads the school pages plus the week's calendar; a Sunday schedule.
3. **Forms and deadlines tracker**: permission slips and fees as to-dos with assignee(s) and due date, nagged until done. **Builds on:** to-dos (multi-assignee + `dueDate`), inbox drop-box, scheduler. **Needs:** a scheduled reminder check for overdue/upcoming to-dos.

### Chores

4. **Chore rotation**: who does what this week, shown on the board and in Slack. **Builds on:** wiki page, to-dos, scheduler. **Needs:** a rotation rule in a skill; a small board widget or a morning-brief section.
5. **Done-and-reward tracker**: kids mark chores done in Slack, points stored in the wiki. **Builds on:** Slack, wiki edits. **Needs:** a points page format; decide whether kid edits skip Approve.

### Meals

6. **Dinner planner**: plan the week from recipes and the calendar (busy nights get easy meals). **Builds on:** `recipes/` pages, calendar, wiki search. **Needs:** a planning skill; a meal-plan page; display on the board.
7. **Shopping list from the plan**: turn the week's meals into the shared Shopping checklist list. **Builds on:** named checklist lists with linked line items, `fetch_url`. **Needs:** ingredient parsing from recipes; grouping by store or aisle.

### Pets

8. **Cat health nudges**: tell us when weight, water or litter visits drift from normal. **Builds on:** Petlibro and Catlink history (about 180 days), scheduled checks. **Needs:** a threshold or trend check and a proactive Slack message.
9. **Vet and meds tracker**: shots, flea treatment and refills as calendar entries with reminders. **Builds on:** `health/` wiki pages, calendar (including repeating events), `pets.md`. **Needs:** a pet-care skill.

### Home

10. **Scenes by voice or message**: "movie night" dims lights, pauses the thermostat change, starts a playlist. **Builds on:** Hue, Spotify, Nest `nest_thermostat`, and presence-heat’s 60‑minute manual pause. **Needs:** a named-scene definition that also pauses presence heat for the scene duration.
11. **Maintenance reminders**: filter changes, smoke-alarm batteries, warranty expiry. **Builds on:** `house/` pages, scheduler, calendar. **Needs:** dates stored in a consistent page format and a monthly check.
12. **Away and bedtime mode**: one request that turns off lights, lowers the thermostat, and reports anything open. **Builds on:** house dashboard (including who's-home), Hue, Nest control, presence-heat auto setback when nobody is home. **Needs:** a short checklist skill; optional one-shot “bedtime” that also pauses or cooperates with presence heat.

### Travel

13. **Trip planner page**: build a trip page (flights, hotel, packing list, documents) from forwarded emails. **Builds on:** inbox drop-box, `travel/` wiki, web fetch, calendar. **Needs:** extract confirmation details into a trip template; a packing list per person based on weather.

### Money

14. **Price watch and bills due**: watch a product page, and list bills due this week from forwarded emails. **Builds on:** scheduled checks with web fetch, inbox scan, to-dos with `dueDate`. **Needs:** a bill extraction rule and a decision about privacy for money information (the wiki is shared).

### Memory

15. **"What did we decide?" family log**: after a conversation or decision, save a short dated note and retrieve it later (gift ideas, school choices, medical advice). **Builds on:** wiki pages, `save_skill`, search. **Needs:** a decisions page format and a prompt habit to log them.
16. **Private notes for each person (Layer B)**: finish the planned personal repos so personal context is truly private. **Builds on:** `.context` design, fact weights. **Needs:** per-person GitHub repo and token handling; web AI tab support for personal memory.
17. **Yearly "gift and sizes" memory**: kids' sizes, gift ideas, party notes, resurfaced a month before a birthday. **Builds on:** `people/` pages, calendar, scheduler. **Needs:** birthdays as structured data and a "30 days before" run.
18. **Personal context on the web** *(shipped)*: signed-in board chat maps Google email → people page `email:` + `slack: U…` and reuses the same `.context/<U…>/` folder (Cool/Thanks too). Settings shows the dual-link status; still needs each adult people page filled with both fields (see `docs/WIKI.md`).
19. **Phone nudges for brief and Approvals**: Web Push (or equivalent) when the morning brief is ready or a write needs Approve, even if the PWA is closed. **Builds on:** Google Sign-In / PWA install, morning brief, Approve flow. **Needs:** push subscriptions, service worker, VAPID keys; keep Slack until this works on family phones.
20. **Google-first web identity** *(in progress)*: Strava and board tool actors prefer `email:…` with aliases from `slack:` / `board:`. **Next:** Web Push, then soft-retire Slack-only delivery; optional later rename of `.context/<U…>/` (still Slack-folder names today).
