# PEARL 2027 — Architecture Document

## 1. System Diagram

```mermaid
flowchart LR
  subgraph Web["web — Nginx 1.27 Alpine (:8080 -> :80)"]
    SPA["Built React SPA\n(Vite dist/, /sw.js offline shell)"]
    PRX["Reverse Proxy /api/\n(proxy_buffering off for SSE)"]
  end

  subgraph API["api — Node 22 Alpine + Express (:4000, internal)"]
    MW["Middleware\n(helmet, CORS, originGuard, HttpOnly JWT,\nrate limits, Zod validate, Idempotency-Key, RBAC)"]
    SVC["Core Services\n(auth, booking, wallet, qr, registration,\nguest, helpDesk, audit, readCache)"]
    BUS["In-Process EventEmitter\n(liveBus for SSE)"]
  end

  subgraph Init["migrate — One-time Init Container (owner role)"]
    MIG["migrate.js (001–014)\n+ applyAppRole.js (pearl_app)\n+ seed.js"]
  end

  subgraph DB["db — PostgreSQL 17 Alpine (no published port)"]
    PG["Tables + Triggers + Exclusion Constraint\n(btree_gist, pgcrypto, append-only ledger & audit)"]
  end

  SPA -- "Cookie JWT + JSON" --> PRX
  PRX -- "HTTP/1.1 + X-Forwarded-For" --> MW
  PRX -. "EventSource SSE (unbuffered)" .-> BUS
  MW --> SVC
  SVC -- "restricted pearl_app" --> PG
  SVC --> BUS
  MIG -- "owner role (exits 0)" --> PG
```

### Container Deployment (`docker compose up --build`)
- **`db` (`postgres:17-alpine`):** Persistent `pearl_pgdata` volume, `pg_isready` health check, **no published host port** (avoids conflicting with host PostgreSQL on `5432`).
- **`migrate` (one-time init):** Waits for `db` healthy; runs `migrate.js`, `applyAppRole.js` (creates/updates least-privilege `pearl_app`), and idempotent `seed.js` using owner credentials, then exits (`service_completed_successfully`).
- **`api` (`server/Dockerfile`, non-root `USER node`):** Waits for `db` healthy and `migrate` completed; connects strictly as `pearl_app` with **no owner credentials** in its environment; sets `TRUST_PROXY=1` (reads Nginx `X-Forwarded-For` for rate limits) and `COOKIE_SECURE` (`false` for local `http://localhost:8080`, `true` behind HTTPS).
- **`web` (`client/Dockerfile`, multi-stage Vite → Nginx):** Waits for `api` healthy; serves static SPA on `http://localhost:8080` with `no-cache` for `/index.html` and `/sw.js`, immutable caching for `/assets/`, and unbuffered `/api/` proxying (`proxy_read_timeout 3600s`) for live SSE streams.
- **Local non-Docker workflow** remains fully supported via `server/.env`, `npm run dev` on `:4000` (API) and `:5173` (Vite proxy).

---

## 2. Database Schema Summary

SQL migrations `001`–`016` in `server/src/db/migrations/`:

| Domain | Tables | Key Guarantees |
|---|---|---|
| **Config & Identity** | `fest_settings`, `clubs`, `users` | `DATE` columns kept as plain `YYYY-MM-DD` via `pg` type parser (zero IST/UTC shift); roles `attendee`, `club`, `vendor`, `admin`; public signup forces `attendee` |
| **Venues & Room Bookings** | `venues`, `room_bookings` | `EXCLUDE USING gist (venue_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status = 'approved')`; trigger blocks non-bookable parent `D Block`; `is_active` & nullable `svg_group_id` support off-map rooms |
| **Events & Schedule** | `events`, `event_sessions` | 1-to-many sessions support multi-day events and Lib Lawns concerts (`starts_at` lawn hold vs. `stage_starts_at` show start); `is_overnight` stores true cross-midnight `TIMESTAMPTZ` |
| **Registrations & Passes** | `registrations`, `my_schedule_items`, `checkins` | Row-locked capacity and duplicate guard, atomic paid registration, signed attendee pass stored encrypted and valid across schedule delays; `checkins` unique per `(registration_id, session_id)` or `(guest_id, session_id)` |
| **Food Stalls & Wallet** | `stalls`, `menu_items`, `wallets`, `casino_chip_balances`, `qr_tokens`, `stall_bills`, `orders`, `order_items`, `wallet_ledger` | `balance_paise >= 0` CHECK; `wallet_ledger` append-only trigger (`ERRCODE 55000`); `idempotency_key UNIQUE`; stall bills preserve server-quoted prices and link to one paid order; legacy club payment QR codes have a buyer-approved ceiling and expire |
| **Guests / Performers** | `guests` | SHA-256 `invite_token_hash` (raw token never persisted), `invite_status` (`pending`/`accepted`/`declined`), `invited_at`/`responded_at`, arrival/departure, accommodation, transport, rider notes, signed `pass_jti` + `pass_token` |
| **Operations & Help Desk** | `department_help_desk`, `announcements`, `audit_logs` | 13 G Block bodies (DoRA & LSD linked to existing clubs); `contacts JSONB` for multi-contact bodies (SUC, CRC, EC); room-sharing conflict guard |

---

## 3. Tech Choices & Reasons

- **PERN Stack (PostgreSQL, Express, React, Node):** Matches the hackathon ground rule with zero external backend dependencies.
- **PostgreSQL 17 with `btree_gist` & triggers:** Enforces room non-overlap, wallet non-negativity, ledger immutability, and single-use check-ins **inside the database**, so even racing concurrent HTTP requests cannot corrupt state.
- **HttpOnly JWT Cookie + Role-Split Routes:** Prevents XSS token theft and enforces permissions strictly on the server (`/api/attendee`, `/api/club`, `/api/vendor`, `/api/guest`, `/api/admin`).
- **Custom HMAC-SHA256 Signed QR Tokens (`qrService.js`):** Core verification logic written in-house with `node:crypto` timing-safe comparisons, purpose binding (`wallet_pay`, `event_pass`, `guest_pass`), nonce hashing, and short TTL on payment codes.
- **Server-Sent Events (`EventSource`) over an in-process `EventEmitter`:** Real-time dashboard KPIs, event registration counts, and check-ins push instantaneously with native browser reconnect and zero WebSocket infrastructure overhead.
- **Pure Client SVG Map & Canvas Hero:** Uses unmodified `pearl-campus-map-v2.svg` with keyboard/touch zoom & pan plus list fallback (zero invented GPS coordinates). 2D Canvas renders the 3D mirrorball with DPR capped at 2, pauses off screen/hidden tabs, and respects `prefers-reduced-motion`.
- **Self-Hosted TeX Gyre Heros Bold:** Guarantees consistent Helvetica Bold typography without external font CDNs.
