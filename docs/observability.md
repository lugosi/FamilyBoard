# Board observability (ops)

FamilyBoard logs lightweight request timings so Master can see slow or failing widgets from TrueNAS / Docker logs instead of waiting for wall complaints.

No paid SaaS is required. Everything is stdout JSON with a stable prefix.

## What is logged

Every instrumented line starts with **`[fb-obs]`** then one JSON object.

| `kind` | Where it comes from | Useful fields |
|--------|---------------------|---------------|
| `api` | Server wrappers on key GET routes | `route`, `ms`, `status`, `outcome` (`ok` / `slow` / `error` / `skip`) |
| `board.poll` | Wall / browser `fetchBoard` summary via `POST /api/obs/board` | `totalMs`, `slow`, `failed`, `slowNames`, `failedNames`, `parts[]` |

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
# Everything
grep '\[fb-obs\]' /path/to/familyboard.log

# Only slow or failed API calls
grep '\[fb-obs\]' … | grep -E '"outcome":"(slow|error)"'

# Board poll summaries that marked a slow/failed part
grep '\[fb-obs\]' … | grep '"kind":"board.poll"' | grep -E '"slow":true|"failed":true'

# One widget
grep '\[fb-obs\]' … | grep '"route":"petlibro"'
grep '\[fb-obs\]' … | grep '"name":"spotify.now-playing"'
```

Docker example:

```bash
docker logs familyboard 2>&1 | grep '\[fb-obs\]'
```

Wall context: shared screen at `https://app.lutin.org` as `teslaziggy`. The browser posts each completed Board poll so **wall timings appear in server logs**, not only in Chromium’s console.

## Env knobs

| Variable | Default | Meaning |
|----------|---------|---------|
| `BOARD_OBS` | `1` | `1` = log ok/slow/error (skip 501). `slow` / `errors` = only slow+error. `all` / `verbose` = include 501. `0` / `off` = disable. |
| `BOARD_OBS_SLOW_MS` | `3000` | Mark `outcome=slow` at or above this duration. |

Documented in `.env.example`. Safe for Pi4 wall: one short JSON line per API hit + one poll summary (~once/minute while the Board is visible).

## Client DevTools

- Network → response headers `Server-Timing` / `X-Fb-Obs` on instrumented APIs.
- Console → `console.debug` of the same `[fb-obs]` poll line (enable Verbose in Chrome if filtered).
