# Wi‑Fi who’s-home (TrueNAS sidecar)

FamilyBoard can show which family members are home by probing reserved phone IPs on the LAN. The Next.js app stores mappings and state; a small **sidecar** on TrueNAS does the network probes.

## Setup

1. **DHCP reservations** on your router for each phone.
2. On each phone, for the **home SSID only**, turn **Private Wi‑Fi Address** off.
3. In FamilyBoard **Settings → Who’s home**, assign each wiki `people/` page an IP (or leave blank for None). Mappings are stored in `DATA_DIR/presence-devices.json` (not the wiki).
4. Optional: set `PRESENCE_REPORT_TOKEN` on FamilyBoard and the same value on the sidecar (required if the board unlock gate is on — `/api/presence/report` is public but token-checked).
5. Run the sidecar with the FamilyBoard data volume mounted read-only:

```bash
PRESENCE_API_URL=http://127.0.0.1:3000 \
PRESENCE_DEVICES_FILE=/data/presence-devices.json \
PRESENCE_REPORT_TOKEN=your-token \
node scripts/presence-sidecar.mjs
```

Prefer **host networking** (or equivalent LAN access) so ICMP/TCP probes reach phones. Compose sketch:

```yaml
services:
  familyboard:
    # … existing app …
    volumes:
      - familyboard-data:/data
  presence:
    image: node:22-alpine
    network_mode: host
    working_dir: /app
    volumes:
      - familyboard-data:/data:ro
      - ./scripts/presence-sidecar.mjs:/app/presence-sidecar.mjs:ro
    environment:
      PRESENCE_API_URL: http://127.0.0.1:3000
      PRESENCE_DEVICES_FILE: /data/presence-devices.json
      PRESENCE_REPORT_TOKEN: ${PRESENCE_REPORT_TOKEN:-}
    command: ["node", "presence-sidecar.mjs"]
    restart: unless-stopped
```

## Behaviour

- Sidecar probes each mapped IP (TCP to common ports, then `ping`).
- `POST /api/presence/report` updates `DATA_DIR/presence-state.json`.
- A phone stays **Home** for ~12 minutes after last success (phones sleep Wi‑Fi).
- Board widget **Who’s home** and the house dashboard / assistant use `GET /api/presence`.

## APIs

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/presence` | Snapshot for Board / agent |
| GET/PUT | `/api/presence/devices` | Settings mappings |
| POST | `/api/presence/report` | Sidecar ingest (`x-presence-token` or Bearer) |
