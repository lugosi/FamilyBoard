# Wi‑Fi who’s-home

FamilyBoard shows which family members are home by probing reserved phone IPs on the LAN. **Probing runs inside FamilyBoard** (same background tick as other jobs). No separate TrueNAS process is required.

## Setup

1. **DHCP reservations** on your router for each phone.
2. On each phone, for the **home SSID only**, turn **Private Wi‑Fi Address** off.
3. Keep the family roster in wiki **`people/members.md`** as bullets like `- **Hugo**: Parent` or `- **[Caroline](caroline.md)** (Caro): Parent`. Settings → **Household settings** → Who’s home lists those names (not every `people/*` topic page). Assign each a reserved phone IP. Mappings live in household `DATA_DIR/presence-devices.json` (not per Sign-In user, not the wiki) — wall and every personal Sign-In see the same map. Legacy keys under `people/*.md` or `local/*` are remapped onto `members/*` when the slug, stored name, or nickname in parentheses matches. A literal `- **Name**: …` template line is ignored.
4. Wait about a minute — the in-app probe updates `DATA_DIR/presence-state.json` and the **Who’s home** widget.

FamilyBoard must be able to reach those IPs on the LAN (same requirement as Hue). If Hue already works from the TrueNAS app, presence probing should too.

## Behaviour

- Every ~60s (override with `PRESENCE_PROBE_INTERVAL_MS`), FamilyBoard TCP-probes mapped IPs (then `ping` if available).
- A phone stays **Home** for ~12 minutes after last success (phones sleep Wi‑Fi).
- Board widget, house dashboard, and the assistant use `GET /api/presence`.
- Disable in-app probing with `PRESENCE_PROBE_ENABLED=0`.
- Optional **presence heat** (Indoor widget / `DATA_DIR/nest-presence-heat.json`, off by default) reads this snapshot and auto-sets Nest heat (default quiet before apply is **0** minutes; Indoor can raise it) — see `GET/PATCH /api/nest/presence-heat`. Edit day/night temps, quiet, override pause, and enable on the Indoor card (primary); **Add to chat** remains for plain-language tweaks via `nest_presence_heat`.

## Optional external reporter

`POST /api/presence/report` still accepts sightings (optional `PRESENCE_REPORT_TOKEN`) if you prefer a host-network companion or a router integration later. The bundled `scripts/presence-sidecar.mjs` is **optional**, not required.

## APIs

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/presence` | Snapshot for Board / agent |
| GET/PUT | `/api/presence/devices` | Settings mappings |
| POST | `/api/presence/report` | Optional external ingest |
