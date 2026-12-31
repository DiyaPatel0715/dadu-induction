# PEARL 2027 — Security & Failure Note

## 1. Fraud & Unauthorized Access
- **Server-side session revocation:** `POST /api/auth/logout` increments `users.token_version`, so any copied JWT cookie is immediately rejected by `requireAuth` (`401 REVOKED_SESSION`).
- **Forged, altered, or expired QR codes:** Every QR token (`wallet_pay`, `event_pass`, `guest_pass`) is signed with HMAC-SHA256 (`crypto.timingSafeEqual`). The server verifies the signature, nonce hash, purpose and database record. Door staff can scan a confirmed attendee pass after a schedule delay. Cancelled, unpaid and previously used passes are rejected. Guest passes and invitation links keep their expiry rules.
- **Encrypted pass storage at rest:** Usable event and guest pass tokens are never stored in plaintext in PostgreSQL (`registrations.pass_token` and `guests.pass_token` are `NULL`); they are stored encrypted with AES-256-GCM in `pass_token_enc` (`enc1:...`). Guest invite tokens are stored only as SHA-256 hashes.
- **Buyer amount protection:** The server computes each stall bill from its menu and saves the itemized amount. A stall QR identifies that bill. An authenticated attendee reviews and confirms the amount using their own wallet. Club payment QRs continue to use an approved maximum.
- **Mock payment intent state machine:** Top-ups flow through `mock_payment_intents` (`PENDING` → `SUCCESS` or `FAILED`). The wallet is credited strictly once on `SUCCESS` (with a `simulateFailure` option in the UI and API for testing `FAILED` with `₹0` credited).
- **Replay and double charges:** Stall bills lock the bill and wallet while creating the sale and ledger entry. The completed bill points to one order. Club payment QRs retain their short expiry and single-use check. For paid events the registration, debit and pass are committed together.
- **Campus-NAT-safe rate limiting:**
  - Failed logins: per `(IP, email)` (`5 / 15 min`, cleared on success), per `email` (`15 / 15 min`), and per `IP` (`300 / 15 min` flood valve).
  - Public sign-up: per `(IP, email)` (`5 / 15 min`) plus per `IP` (`60 / 15 min`).
  - Authenticated wallet/QR actions: keyed strictly by `userId` (`topup` `15/min`, `qrCreate` `20/min`, `redeem` `60/min`) so students sharing campus Wi-Fi never block each other.
- **Password policy & CSRF origin defense:** New accounts (public sign-up and admin account creation) require at least `8` characters (`zod` + HTML `minLength={8}`); existing demo logins (`pearl2027`) continue working. `originGuard` rejects state-changing requests (`POST`/`PUT`/`PATCH`/`DELETE`) from untrusted `Origin` or `Referer` headers (`403 UNTRUSTED_ORIGIN`).
- **Audit logging & anomaly flagging:** `audit_logs` records logins, failed logins, logouts, sign-ups, top-ups (`pending`/`success`/`failed`), debits, redemptions, failed scans, check-ins, guest changes, and booking changes. `sanitizeMeta` recursively strips keys matching `password`, `token`, `secret`, `auth`, `cookie`, `nonce`, `signature`, and `cvv`. Read-only `GET /api/admin/audit` (and the Admin `Security` tab) flags `>= 3` failed logins in 15 min, `>= 3` failed scans in 10 min, and `3+` redemptions within 10 s.
- **Cross-role isolation, injection safety & privacy:** Public signup forces `role = 'attendee'`. All SQL uses parameterized queries (`$1, $2, ...`). Server RBAC isolates vendors to their own stall/orders, clubs to their own events/CSVs, Help Desk contacts to `admin`/`club` only, and blocks `admin`/`vendor` from event registration, `My Schedule`, and `My Passes` (`403`). `"I need help"` responses omit private StuCCAN phone numbers. CSV exports neutralize spreadsheet formulas (`=`, `+`, `-`, `@`, `\t`, `\r`). React escapes all rendered text (no `dangerouslySetInnerHTML` on user input).
- **Dependency audit:** `npm audit --omit=dev` on `server/` passes with **0 vulnerabilities**.

## 2. Concurrency & Data Integrity
- **Room double-booking:** Postgres `EXCLUDE USING gist` constraint on `tstzrange(starts_at, ends_at, '[)')` for approved bookings (`testStage4Bookings.js`: simultaneous overlapping approvals yield 1 winner, 1 conflict).
- **Wallet overspend & parallel scans:** Debits acquire `FOR UPDATE` row locks on the payment source and wallet, enforce `CHECK (balance_paise >= 0)`, and append to immutable `wallet_ledger` (`ERRCODE 55000` on `UPDATE`/`DELETE`; `TRUNCATE` blocked by trigger/FK).
- **Immutable audit log:** `audit_logs` has `BEFORE UPDATE OR DELETE` and `BEFORE TRUNCATE` triggers raising `ERRCODE 55000` (even for the table owner).
- **Last-seat registrations:** `events`/`event_sessions` row lock (`FOR UPDATE`) serializes concurrent sign-ups (1 confirmed, remaining `409 REGISTRATIONS_CLOSED`; `testRoundChanges.js`).
- **Idempotency:** Top-ups and redemptions require `Idempotency-Key` stored uniquely in `orders`, `wallet_ledger`, and `mock_payment_intents`; retries replay the original receipt safely.

## 3. Restricted DB User Setup (Windows PowerShell)
Run migrations as the schema owner (`MIGRATE_DATABASE_URL`) and run the API server as a least-privilege role (`DATABASE_URL` = `pearl_app`) that cannot alter tables, disable triggers, or `UPDATE`/`DELETE`/`TRUNCATE` `wallet_ledger` or `audit_logs`.

```powershell
# 1. Create the restricted runtime role once as the PostgreSQL superuser:
#    (Replace the placeholder password before running!)
psql -U postgres -d pearl_fest -f server/src/db/setupAppRole.sql

# 2. In server/.env, keep the owner URL only for migrations and point runtime to pearl_app:
#    MIGRATE_DATABASE_URL=postgresql://pearl:<OWNER_PASS>@localhost:5432/pearl_fest
#    DATABASE_URL=postgresql://pearl_app:<APP_PASS>@localhost:5432/pearl_fest

# 3. Apply future migrations using MIGRATE_DATABASE_URL:
npm.cmd --prefix server run db:migrate

# 4. Restart the API server so runtime queries use pearl_app.
```

## 4. Verification Status (Verified vs. Not Verified)
- **Verified live (`15/15` automated test suites passing + `vite build` + `npm audit`):**
  - Server-side logout revocation (`401 REVOKED_SESSION`), untrusted `Origin`/`Referer` blocking (`403 UNTRUSTED_ORIGIN`), `8`-char password rule for new accounts (demo logins still work).
  - Encrypted `pass_token_enc` (`enc1:...`) with `pass_token = NULL` across all registrations & guests (both newly created and migrated existing rows: `0` plaintext remaining).
  - Guest pass expiry (`410 PASS_EXPIRED`) and guest invite link expiry (`410 INVITE_EXPIRED`). The updated attendee pass and stall bill flows were checked separately against a fresh demo database.
  - Campus-NAT-safe rate limits (`429 RATE_LIMITED`) for sign-up, top-up, QR creation, and redemption without blocking a second user on the same IP.
  - Mock top-up `PENDING → FAILED` (`₹0` credited), `PENDING → SUCCESS` (single credit), idempotent replay safety.
  - `audit_logs` recording + anomaly flagging (`repeated_failed_logins`, `repeated_failed_scans`, `fast_redemptions`) + `sanitizeMeta` secret stripping + `55000`/`0A000` trigger/FK blocks on `UPDATE`, `DELETE`, `TRUNCATE`.
  - Parameterized SQL-injection (`' OR 1=1 --`) and script-injection (`<script>alert(1)</script>`) inputs handled safely without DB errors or raw HTML execution.
  - Production `npm.cmd --prefix server audit --omit=dev`: **0 vulnerabilities**.
- **Not verified in this environment:**
  - Switching the live running server from `pearl` to `pearl_app` could **not** be executed automatically here because the `pearl` DB role has `rolsuper = false`, `rolcreaterole = false`, and `rolcreatedb = false` and cannot run `CREATE ROLE`. Follow the PowerShell steps in Section 3 as the `postgres` superuser to complete and verify runtime role separation.
  - Distributed rate limiting / Redis-backed SSE pub/sub for multi-node deployments (current limiters and SSE bus are single-process in-memory).
  - Interactive 360px browser screenshot verification of the new `Security` tab and `Simulate payment failure` checkbox was unavailable in this restarted session (verify manually at `/admin?tab=audit` and `/attendee/wallet`).

## 5. Peak Load — Measured Benchmark (Not Projected)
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
- **Known limits:** All `30` registrations hit the same single event row lock (`FOR UPDATE`), and Node ran single-process on a laptop alongside Postgres. Multi-thousand-user campus peaks would require horizontal instances, Redis-backed SSE pub/sub, and distributed rate limiting.

## 6. Network Drops & Offline Passes
- **Production Service Worker (`client/public/sw.js`):** Caches static app assets and falls back to cached `/index.html` on navigation so `/attendee/passes` and `/guest?invite=<token>` reopen after a full reload with **zero network**. API responses (`/api/*`) are never cached in the service worker.
- **Safe offline-only pass session:** When `/api/auth/me` fails due to a network error (never `401`/`403`), `AuthProvider` restores a minimal `{ id, name, role }` snapshot solely to view cached passes on `/attendee/passes`; other protected pages show an offline notice. Logout clears both the offline session and all cached passes/guest QRs.
- **Safe payment retries & manual QR fallback:** Retrying with the same `Idempotency-Key` never double-charges; `QrScanner` pairs camera scanning with a paste-code fallback.
