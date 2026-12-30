# PEARL 2027 — Security & Failure Note

## 1. Fraud & Unauthorized Access
- **Forged or altered QR codes:** Every QR token (`wallet_pay`, `event_pass`, `guest_pass`) is signed with HMAC-SHA256 (`crypto.timingSafeEqual`). Server verifies signature, nonce hash, exact `purpose`, and `qr_tokens` database row. Tampering fails immediately with `403`.
- **Buyer amount protection:** Payment QRs require an explicit buyer-approved ceiling (`max_amount_paise` + `approved_by_user_at` enforced by DB CHECK constraint). Vendors and clubs never supply prices — totals are computed solely from server-side `menu_items` or `events.entry_fee_paise`.
- **Replay & double-spend:** Payment QRs are short-lived and single-use (`used_at` marked inside the same DB transaction with row lock). Expired or reused QRs fail with `409`.
- **Cross-role & cross-tenant isolation:** Public signup forces `role = 'attendee'`. Server middleware enforces RBAC on every route:
  - Vendors only mutate/view their own stall and orders; cross-stall writes return `403`.
  - Clubs only see registrations/CSVs and redeem payments for their own club's events.
  - Admins and vendors are blocked from event registration, `My Schedule`, and `My Passes` (`403`).
  - Department Help Desk is restricted to `admin` and `club` only (`401`/`403` for all others).
- **Guest invite privacy & CSV safety:** Guest invite tokens are stored only as SHA-256 hashes; `/api/guest/overview` omits email/phone/pass tokens. CSV exports neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, `\t`, `\r`).

## 2. Concurrency & Data Integrity
- **Room double-booking:** Backed by a Postgres `EXCLUDE USING gist` constraint on `tstzrange(starts_at, ends_at, '[)')` for approved bookings. Simultaneous overlapping approvals result in exactly **1 winner** and **1 conflict (`409`)**.
- **Wallet overspend & parallel scans:** Debits acquire `SELECT ... FOR UPDATE` on both `qr_tokens` and `wallets`, enforce `CHECK (balance_paise >= 0)`, and write to an **append-only `wallet_ledger`** (trigger blocks `UPDATE`/`DELETE`).
- **Last-seat registrations:** `registerForEvent` locks the `events` row (`FOR UPDATE`) so simultaneous final-seat requests serialize strictly: **1 confirmed**, remaining **waitlisted**.
- **Idempotency:** Mock top-ups and redemptions require an `Idempotency-Key` header stored uniquely in `orders` and `wallet_ledger`; retries replay the original receipt without charging or crediting twice.

## 3. Peak Load Strategy
- **Indexed queries:** Composite indexes on `room_bookings(venue_id, starts_at, ends_at)`, `event_sessions(display_day, starts_at)`, `wallet_ledger(wallet_user_id, created_at DESC)`, and `checkins(venue_id, checked_in_at DESC)`.
- **Debounced SSE broadcasts:** `liveBus` coalesces rapid bursts over 150ms windows before querying aggregate KPI snapshots, preventing thundering-herd DB reads during concert entry rushes.
- **Connection pooling & bounded limits:** `pg` pool bounds concurrent DB connections; Express caps JSON bodies at `1mb`. Crowd Planner exposes only pre-aggregated hourly counts with zero PII.

## 4. Network Drops & Degraded Mode
- **Offline-capable QR passes:** Both attendee event passes (`/attendee/passes`) and guest invite passes (`/guest?invite=...`) cache their signed QR payload in `localStorage`, so passes open at venue gates even on weak or dropped campus Wi-Fi.
- **Safe payment retries:** Dropping mid-checkout and retrying with the same `Idempotency-Key` returns the existing result cleanly — never double-charges.
- **Manual QR fallback:** `QrScanner` pairs camera scanning with a paste-code fallback for dim lighting or denied camera permissions.
- **Graceful SSE reconnect:** Browser `EventSource` automatically reconnects after transient drops with 25-second heartbeats, and all admin tables stay usable via standard REST fetch.
