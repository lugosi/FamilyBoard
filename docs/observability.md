# Board observability (ops)

FamilyBoard logs lightweight request timings **and** privacy-safe product behavior so Master can see slow widgets and what the household actually does — without a paid SaaS.

There are two read paths:

1. **Stdout** (TrueNAS / Docker) — greppable `[fb-obs]` / `[fb-ux]` lines. UX lines may include allowlist **email** + Google **sub** for SSH ops.
2. **Board share** (preferred for Cursor chat / agents) — Sign-In–gated ring buffer via `GET /api/obs/recent` or the `board_observability_logs` agent tool. Export is **always scrubbed**: role + platform + short `actorHash` only — **no** raw emails, names, chat text, or tokens.

Everything is stdout JSON with stable prefixes; the ring buffer stores the scrubbed export form in memory and `DATA_DIR/obs-ring.json`.

## What is logged

### Timings — `[fb-obs]`

| `kind` | Where it comes from | Useful fields |
|--------|---------------------|---------------|
| `api` | Server wrappers on key GET routes | `route`, `ms`, `status`, `outcome` (`ok` / `slow` / `error` / `skip`) |
| `board.poll` | Wall / browser `fetchBoard` summary via `POST /api/obs/board` | `totalMs`, `slow`, `failed`, `slowNames`, `failedNames`, `parts[]` |

### Behavior — `[fb-ux]`

Allowlisted client/server events via `POST /api/obs/ux` (plus auth callbacks on the server). **Every line includes who + where:**

| Field | Meaning |
|-------|---------|
| `actor.email` | Signed-in Google **allowlist** email (lowercased), or `null` if unlocked/anon |
| `actor.sub` | Google subject id when known (stable), else `null` |
| `actor.role` | `wall` (shared kiosk account) / `member` (other Sign-In) / `anon` |
| `platform` | `wall` (desktop-class wall session) / `phone` (narrow viewport or mobile UA) / `desktop` |

Still never log chat/prompt text, calendar titles, names, or tokens. Free-form `props` are scrubbed; unknown event names are dropped. Identity lives only on `actor`, not in props.

| `name` | When | Safe props (examples) |
|--------|------|------------------------|
| `shell.tab` | Desktop Board ↔ AI | `from`, `to` |
| `shell.mobile` | Phone bottom nav | `to` (`ai` / `calendar` / `home` / `todos` / `wiki`) |
| `shell.ai_view` | AI Chat / Todos / Wiki / Schedules | `to`, `todos` (bool) |
| `shell.settings` | Gear open/close | `open` |
| `shell.ask` | Board Ask overlay | `open` |
| `shell.visibility` | Tab/screen hidden | `visible` |
| `auth.signin_start` | Unlock → Google | — |
| `auth.signin_error` | Unlock / OAuth failure | `code` (enum key only); `actor.email` when known (e.g. not allowlisted) |
| `auth.signin_ok` | Sign-In callback success | `wall` bool; full `actor` |
| `auth.signout` | Settings → Sign out | — |
| `chat.send` | Assistant send / steer | `chars` bucket, `attachments`, `steered` |
| `widget.collapse` | Collapse/expand | `widget`, `collapsed` |
| `widget.arrange` | Arrange mode | `on` |
| `widget.enable` | Show/hide in Arrange | `widget`, `enabled` |
| `widget.action` | Busy mutation (Hue, CatLink, …) | `action` (ids stripped, e.g. `hue-#`) |

Example line:

```text
[fb-ux] {"ts":"…","kind":"ux","name":"shell.tab","actor":{"email":"teslaziggy@gmail.com","sub":"…","role":"wall"},"platform":"wall","props":{"from":"board","to":"ai"}}
```

Instrumented API routes:

- `weather`
- `petlibro`, `catlink`
- `hue.areas`, `hue.lights`
- `nest.indoor`
- `spotify.now-playing`, `spotify.devices`
- `calendar.calendars`, `calendar.events` (board also reports `calendar.events.today`; on the home weeks view that part is derived client-side at 0ms from the range fetch)

Responses also stamp:

- `Server-Timing: fb;desc="<route>";dur=<ms>` (Chrome DevTools → Network)
- `X-Fb-Obs: <route>;dur=<ms>;outcome=<…>`

`outcome=skip` is HTTP **501** (not configured). Those are omitted from default logs to keep noise down.

Default **slow** threshold: **3000 ms** (`BOARD_OBS_SLOW_MS`).

## How Master / Cursor pulls logs (preferred)

No Docker scrape required. Events are buffered as they are logged.

### From FamilyBoard AI chat (or Slack)

Ask something like:

> Show recent slow board observability logs  
> What UX events happened on phone in the last buffer?

The assistant calls **`board_observability_logs`** (`limit`, optional `channel`=`obs`|`ux`|`all`, optional `outcome`=`slow`|`error`). Reply rows are scrubbed (`scrubbed: true`).

### From HTTP (household Sign-In)

When `BOARD_GOOGLE_ALLOWLIST` is set, requests need a valid `fb_user` cookie (same Sign-In as the board). Local/dev with an empty allowlist (unlocked board) skips that gate.

```bash
# Recent mix (default limit 40)
curl -sS -b "fb_user=<session>" 'https://app.lutin.org/api/obs/recent'

# Slow / failed timings only
curl -sS -b "fb_user=<session>" 'https://app.lutin.org/api/obs/recent?channel=obs&outcome=slow&limit=80'

# Behavior only
curl -sS -b "fb_user=<session>" 'https://app.lutin.org/api/obs/recent?channel=ux&limit=50'
```

Response shape (abbreviated):

```json
{
  "ok": true,
  "scrubbed": true,
  "capacity": 400,
  "total": 120,
  "count": 40,
  "events": [
    {
      "channel": "obs",
      "kind": "api",
      "route": "petlibro",
      "ms": 4200,
      "outcome": "slow"
    },
    {
      "channel": "ux",
      "name": "shell.tab",
      "actor": { "role": "wall", "actorHash": "a1b2c3d4e5f6" },
      "platform": "wall",
      "props": { "from": "board", "to": "ai" }
    }
  ]
}
```

`actorHash` is a short SHA-256 of the allowlist email (or Google `sub` if no email) — stable for correlating the same person across rows, not reversible to an address.

### Export scrubbing (hard rule)

| Kept on export | Stripped / never exported |
|----------------|---------------------------|
| `role`, `platform`, `actorHash` | Raw `email`, Google `sub`, display names |
| Timing fields (`route`, `ms`, `outcome`, …) | Chat/prompt text, calendar titles |
| Allowlisted UX `props` (already sanitized) | Tokens / Bearer strings; email-shaped substrings in `err` |

Stdout Docker lines are **not** re-scrubbed (ops may still `grep` an allowlist email there). Shared pull paths always go through `obs-export.ts`.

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

# Who / which client (stdout only — not available on scrubbed export)
grep '\[fb-ux\]' … | grep 'teslaziggy@gmail.com'
grep '\[fb-ux\]' … | grep '"platform":"phone"'
grep '\[fb-ux\]' … | grep '"role":"member"'
```

Docker example:

```bash
docker logs familyboard 2>&1 | grep -E '\[fb-obs\]|\[fb-ux\]'
```

Wall context: shared screen at `https://app.lutin.org` as `teslaziggy`. The browser posts Board poll timings and UX events so they appear in **server** logs **and** the scrubbed ring buffer, not only Chromium.

## Env knobs

| Variable | Default | Meaning |
|----------|---------|---------|
| `BOARD_OBS` | `1` | Timings: `1` = ok/slow/error (skip 501). `slow` / `errors` = only slow+error. `all` / `verbose` = include 501. `0` / `off` = disable. |
| `BOARD_OBS_SLOW_MS` | `3000` | Mark `outcome=slow` at or above this many ms. |
| `BOARD_UX` | same as `BOARD_OBS` | Behavior events: `1` on, `0` / `off` disable. Independent of timings when set. |
| `BOARD_OBS_BUFFER` | `400` | Ring capacity (in-memory + `DATA_DIR/obs-ring.json` scrubbed rows). Max 2000. |

Documented in `.env.example`. Pi4-friendly: short JSON lines; UX fires only on real user actions (not every poll).

## Client DevTools

- Network → `Server-Timing` / `X-Fb-Obs` on instrumented APIs; `POST /api/obs/ux` for behavior; `GET /api/obs/recent` for scrubbed buffer pull.
- Console → `console.debug` of `[fb-obs]` / `[fb-ux]` lines (enable Verbose if filtered).
