# PEARL 2027 — Security & Failure Note

## 1. Fraud & Unauthorized Access
- **Forged or altered QR codes:** Every QR token (`wallet_pay`, `event_pass`, `guest_pass`) is signed with HMAC-SHA256 (`crypto.timingSafeEqual`). Server verifies signature, nonce hash, exact `purpose`, and `qr_tokens` database row. Tampering returns `403`.
- **Buyer amount protection:** Payment QRs require an explicit buyer-approved ceiling (`max_amount_paise` + `approved_by_user_at` enforced by DB `CHECK`). Vendors and clubs never supply prices — totals are computed solely from server-side `menu_items` or `events.entry_fee_paise`.
- **Replay, double-spend & double-charge:** Payment QRs are short-lived and single-use (`used_at` marked inside the same DB transaction with `FOR UPDATE`). Paid event registrations lock `registrations` (`FOR UPDATE`), enforce a unique partial index on `paid_ledger_id`, and reject repeat charges with `409 ALREADY_PAID`.
- **Campus-NAT-safe login rate limiting:** Failed logins are limited per `(IP, email)` (`5` per `15 min`, cleared on success), per `email` (`15` per `15 min`), and per `IP` (`300` per `15 min` flood valve) so one mistyping student behind shared campus Wi-Fi never blocks everyone else.
- **Cross-role isolation & privacy:** Public signup forces `role = 'attendee'`. Server RBAC isolates vendors to their own stall/orders, clubs to their own events/CSVs, Help Desk contacts to `admin`/`club` only, and blocks `admin`/`vendor` from event registration, `My Schedule`, and `My Passes` (`403`). Guest invite tokens are stored only as SHA-256 hashes; `"I need help"` responses omit private StuCCAN phone numbers. CSV exports neutralize spreadsheet formulas (`=`, `+`, `-`, `@`, `\t`, `\r`).
- **Dependency audit:** `npm audit` on `server/` passes with **0 vulnerabilities** after upgrading `zod` to `4.6.7`.

## 2. Concurrency & Data Integrity
- **Room double-booking:** Postgres `EXCLUDE USING gist` constraint on `tstzrange(starts_at, ends_at, '[)')` for approved bookings (`testStage4Bookings.js`: simultaneous overlapping approvals yield 1 winner, 1 conflict).
- **Wallet overspend & parallel scans:** Debits acquire `FOR UPDATE` row locks on `qr_tokens` and `wallets`, enforce `CHECK (balance_paise >= 0)`, and append to immutable `wallet_ledger` (`ERRCODE 55000` on `UPDATE`/`DELETE`; verified by `testStage5Wallet.js`).
- **Last-seat registrations:** `events` row lock (`FOR UPDATE`) serializes concurrent sign-ups (1 confirmed, remaining waitlisted; `testStage3Registrations.js`).
- **Idempotency:** Top-ups and redemptions require `Idempotency-Key` stored uniquely in `orders` and `wallet_ledger`; retries replay the original receipt safely.

## 3. Peak Load — Measured Benchmark (Not Projected)
Measured with `node server/src/scripts/loadTest.js` against an isolated schema (`pearl_loadtest`, dropped after run):
- **Machine:** `Windows_NT 10.0.26300 (x64)`, Intel Core `i5-10210U @ 1.60GHz` (`8` logical cores), `7.8 GB` RAM, Node `v24.11.1`, `PostgreSQL 17.7`.
- **Workload:** `180` mixed operations at **concurrency = 20** (`120` browse across `/api/schedule`, `/api/stalls`, `/api/events`; `30` registrations; `30` wallet QR issue + vendor redeem pairs).
- **Results (BEFORE vs AFTER 10s TTL public read cache with mutation invalidation):**
  - **Before (`bf2777c`):** `5.61s` total (`32.1 ops/sec`), `0` failures
    - `browse` (`120/120`): `p50=290.6ms`, `p95=1984.0ms`, `p99=2053.0ms`
    - `register` (`30/30`): `p50=1040.6ms`, `p95=1656.2ms`, `p99=1682.0ms`
    - `pay` (`30/30`): `p50=391.8ms`, `p95=756.1ms`, `p99=904.4ms`
  - **After (`readCache.js` on `/api/schedule`, `/api/events`, `/api/stalls`):** **`2.89s` total (`62.3 ops/sec`)**, `0` failures
    - `browse` (`120/120`): **`p50=93.2ms`**, `p95=1001.7ms`, `p99=1070.2ms`
    - `register` (`30/30`): **`p50=678.2ms`**, `p95=1046.1ms`, `p99=1048.2ms`
    - `pay` (`30/30`): **`p50=266.8ms`**, `p95=524.9ms`, `p99=543.7ms`
- **Known limits:** All `30` registrations hit the same single event row lock (`FOR UPDATE`), and Node ran single-process on a laptop alongside Postgres. Multi-thousand-user campus peaks would require horizontal instances, Redis-backed SSE pub/sub, and distributed rate limiting (the current login limiter is single-process in-memory).

## 4. Network Drops & Offline Passes
- **Production Service Worker (`client/public/sw.js`):** Caches static app assets and falls back to cached `/index.html` on navigation so `/attendee/passes` and `/guest?invite=<token>` reopen after a full reload with **zero network**. API responses (`/api/*`) are never cached in the service worker.
- **Safe offline-only pass session:** When `/api/auth/me` fails due to a network error (never `401`/`403`), `AuthProvider` restores a minimal `{ id, name, role }` snapshot solely to view cached passes on `/attendee/passes`; other protected pages show an offline notice. Logout clears both the offline session and all cached passes/guest QRs.
- **Safe payment retries & manual QR fallback:** Retrying with the same `Idempotency-Key` never double-charges; `QrScanner` pairs camera scanning with a paste-code fallback.
