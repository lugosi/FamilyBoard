# Board observability (ops)

FamilyBoard logs lightweight request timings **and** privacy-safe product behavior so Master can see slow widgets and what the household actually does from TrueNAS / Docker logs — without a paid SaaS.

Everything is stdout JSON with stable prefixes.

## What is logged

### Timings — `[fb-obs]`

| `kind` | Where it comes from | Useful fields |
|--------|---------------------|---------------|
| `api` | Server wrappers on key GET routes | `route`, `ms`, `status`, `outcome` (`ok` / `slow` / `error` / `skip`) |
| `board.poll` | Wall / browser `fetchBoard` summary via `POST /api/obs/board` | `totalMs`, `slow`, `failed`, `slowNames`, `failedNames`, `parts[]` |

### Behavior — `[fb-ux]`

Allowlisted client/server events via `POST /api/obs/ux` (plus a few auth callbacks on the server). **No emails, names, chat text, calendar titles, or free-form input.** Props are scrubbed again on the server; unknown event names are dropped.

| `name` | When | Safe props (examples) |
|--------|------|------------------------|
| `shell.tab` | Desktop Board ↔ AI | `from`, `to` |
| `shell.mobile` | Phone bottom nav | `to` (`ai` / `calendar` / `home` / `todos` / `wiki`) |
| `shell.ai_view` | AI Chat / Todos / Wiki / Tools | `to`, `todos` (bool) |
| `shell.settings` | Gear open/close | `open` |
| `shell.ask` | Board Ask overlay | `open` |
| `shell.visibility` | Tab/screen hidden | `visible` |
| `auth.signin_start` | Unlock → Google | — |
| `auth.signin_error` | Unlock / OAuth failure | `code` (enum key only) |
| `auth.signin_ok` | Sign-In callback success | `wall` (bool; never the email) |
| `auth.signout` | Settings → Sign out | — |
| `chat.send` | Assistant send / steer | `chars` bucket, `attachments`, `steered` |
| `widget.collapse` | Collapse/expand | `widget`, `collapsed` |
| `widget.arrange` | Arrange mode | `on` |
| `widget.enable` | Show/hide in Arrange | `widget`, `enabled` |
| `widget.action` | Busy mutation (Hue, CatLink, …) | `action` (ids stripped, e.g. `hue-#`) |

Optional `surface`: `phone` / `desktop` / `wall` (coarse device class only).

Instrumented API routes:

- `weather`
- `petlibro`, `catlink`
- `hue.areas`, `hue.lights`
- `nest.indoor`
- `spotify.now-playing`, `spotify.devices`
- `calendar.calendars`, `calendar.events`

Responses also stamp:

- `Server-Timing: fb;desc="<route>";dur=<ms>` (Chrome DevTools → Network)
- `X-Fb-Obs: <route>;dur=<ms>;outcome=<…>`

`outcome=skip` is HTTP **501** (not configured). Those are omitted from default logs to keep noise down.

Default **slow** threshold: **3000 ms** (`BOARD_OBS_SLOW_MS`).

## How Master reads them (TrueNAS / deploy)

On the FamilyBoard container (or host journal that captures it):

```bash
# Timings
grep '\[fb-obs\]' /path/to/familyboard.log
grep '\[fb-obs\]' … | grep -E '"outcome":"(slow|error)"'
grep '\[fb-obs\]' … | grep '"kind":"board.poll"' | grep -E '"slow":true|"failed":true'
grep '\[fb-obs\]' … | grep '"route":"petlibro"'

# Behavior / UX
grep '\[fb-ux\]' /path/to/familyboard.log
grep '\[fb-ux\]' … | grep '"name":"shell.tab"'
grep '\[fb-ux\]' … | grep '"name":"chat.send"'
grep '\[fb-ux\]' … | grep '"name":"widget.action"'
grep '\[fb-ux\]' … | grep 'auth.signin'
```

Docker example:

```bash
docker logs familyboard 2>&1 | grep -E '\[fb-obs\]|\[fb-ux\]'
```

Wall context: shared screen at `https://app.lutin.org` as `teslaziggy`. The browser posts Board poll timings and UX events so they appear in **server** logs, not only Chromium.

## Env knobs

| Variable | Default | Meaning |
|----------|---------|---------|
| `BOARD_OBS` | `1` | Timings: `1` = ok/slow/error (skip 501). `slow` / `errors` = only slow+error. `all` / `verbose` = include 501. `0` / `off` = disable. |
| `BOARD_OBS_SLOW_MS` | `3000` | Mark `outcome=slow` at or above this many ms. |
| `BOARD_UX` | same as `BOARD_OBS` | Behavior events: `1` on, `0` / `off` disable. Independent of timings when set. |

Documented in `.env.example`. Pi4-friendly: short JSON lines; UX fires only on real user actions (not every poll).

## Client DevTools

- Network → `Server-Timing` / `X-Fb-Obs` on instrumented APIs; `POST /api/obs/ux` for behavior.
- Console → `console.debug` of `[fb-obs]` / `[fb-ux]` lines (enable Verbose if filtered).
