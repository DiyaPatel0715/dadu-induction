# PEARL 2027 — Architecture Document

## 1. System Diagram

```mermaid
flowchart LR
  subgraph Client["React SPA (Vite, Mobile-First 360px+)"]
    PUB["Public Pages\n(Home, Schedule, Map, Event Detail)"]
    ATT["Attendee\n(My Schedule, Offline Passes, Wallet)"]
    CLB["Club\n(Bookings, Events/CSV/Check-in, Redeem, Help Desk)"]
    VND["Vendor\n(Stall/Menu, QR Redeem, Crowd Planner)"]
    GST["Guest Portal\n(Invite RSVP, Offline QR Pass, Logistics)"]
    ADM["Admin\n(Live SSE KPIs, Bookings/Rooms, Events, Guests, Sales, Accounts, Help Desk)"]
  end

  subgraph API["Node.js + Express REST & SSE API"]
    MW["Middleware\n(helmet, CORS, HttpOnly JWT, Zod validate, Idempotency-Key, RBAC)"]
    SVC["Core Services\n(auth, booking, wallet, qr, registration, guest, helpDesk)"]
    BUS["In-Process EventEmitter\n(liveBus for SSE)"]
  end

  subgraph DB["PostgreSQL 17"]
    PG["Tables + Triggers + Exclusion Constraint\n(btree_gist, pgcrypto, append-only ledger)"]
  end

  Client -- "HTTPS / Cookie JWT + JSON" --> MW
  ADM -. "EventSource SSE\n/api/admin/live/stream" .-> BUS
  CLB -. "EventSource SSE\n/api/club/events/stream" .-> BUS
  MW --> SVC
  SVC --> PG
  SVC --> BUS
```

---

## 2. Database Schema Summary

Six idempotent SQL migrations (`server/src/db/migrations/001`–`006`):

| Domain | Tables | Key Guarantees |
|---|---|---|
| **Config & Identity** | `fest_settings`, `clubs`, `users` | `DATE` columns kept as plain `YYYY-MM-DD` via `pg` type parser (zero IST/UTC shift); roles `attendee`, `club`, `vendor`, `admin`; public signup forces `attendee` |
| **Venues & Room Bookings** | `venues`, `room_bookings` | `EXCLUDE USING gist (venue_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&) WHERE (status = 'approved')`; trigger blocks non-bookable parent `D Block`; `is_active` & nullable `svg_group_id` support off-map rooms |
| **Events & Schedule** | `events`, `event_sessions` | 1-to-many sessions support multi-day events and Lib Lawns concerts (`starts_at` lawn hold vs. `stage_starts_at` show start); `is_overnight` stores true cross-midnight `TIMESTAMPTZ` |
| **Registrations & Passes** | `registrations`, `my_schedule_items`, `checkins` | Row-locked capacity + waitlist; duplicate guard; `pass_jti` + `pass_token` signed QR pass; `checkins` unique per `(registration_id, session_id)` or `(guest_id, session_id)` |
| **Food Stalls & Wallet** | `stalls`, `menu_items`, `wallets`, `casino_chip_balances`, `qr_tokens`, `orders`, `order_items`, `wallet_ledger` | `balance_paise >= 0` CHECK; `wallet_ledger` append-only trigger (`ERRCODE 55000`); `idempotency_key UNIQUE`; `qr_tokens` enforces buyer-approved `max_amount_paise` + expiry + single-use `used_at` |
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
