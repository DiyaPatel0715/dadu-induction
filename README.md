# PEARL 2027 — BITS Pilani Hyderabad Fest Platform

A PERN-stack (PostgreSQL, Express, React, Node) platform built for the **DADU Hackathon (2nd Semester 2026–27)** to run the multi-day **PEARL** campus fest across attendees, clubs, food vendors, guests/performers, and admins.

> **Mock payments & fake seed data only.** No real money or personal data is used.

---

## Folder Map

```text
dadu/
├── docker-compose.yml              # Full-stack Compose (db, migrate/seed, api, Nginx web on :8080)
├── .env.example                    # Docker Compose env template (copy to .env)
├── .dockerignore                   # Excludes secrets, node_modules, dist, logs from Docker context
├── pearl-campus-map-v2.svg         # Source campus map SVG (venue-* and stall-* IDs)
├── docs/
│   ├── AI_LOG.md                   # Verbatim prompt & workflow log
│   ├── ARCHITECTURE.md             # System diagram, DB schema, tech choices & reasons
│   ├── SECURITY_AND_FAILURE.md     # One-page security & failure note
│   └── PITCH_OUTLINE.md            # 5-minute pitch outline
├── server/
│   ├── .env.example
│   ├── Dockerfile                  # Multi-stage Node 22 Alpine image (non-root `USER node`)
│   ├── .dockerignore
│   └── src/
│       ├── index.js                # HTTP entry & graceful shutdown
│       ├── app.js                  # Express factory (helmet, CORS, cookies, originGuard, routes)
│       ├── config/env.js           # Environment loading & validation
│       ├── db/
│       │   ├── pool.js             # pg Pool, YYYY-MM-DD DATE parser, withTransaction
│       │   ├── migrate.js          # Idempotent SQL migration runner (uses MIGRATE_DATABASE_URL)
│       │   ├── applyAppRole.js     # Idempotent restricted DB role setup (used by Docker init)
│       │   ├── setupAppRole.sql    # Standalone least-privilege pearl_app SQL for local Postgres
│       │   ├── seed.js             # Idempotent fest seed (22–24 Jan 2027, fake data)
│       │   └── migrations/
│       │       ├── 001_initial_schema.sql
│       │       ├── 002_department_help_desk.sql
│       │       ├── 003_help_desk_contacts.sql
│       │       ├── 004_venue_active_flag.sql
│       │       ├── 005_registration_pass_jti.sql
│       │       ├── 006_guest_pass_token.sql
│       │       ├── 007_registration_payment.sql
│       │       ├── 008_help_requests.sql
│       │       ├── 009_menu_wait_time.sql
│       │       ├── 010_help_requests_and_icc.sql
│       │       ├── 011_events_featured.sql
│       │       ├── 012_club_help_requests.sql
│       │       ├── 013_cohosts_slots_neon_party.sql
│       │       ├── 014_security_hardening.sql
│       │       ├── 015_booking_public_events.sql
│       │       └── 016_stall_bills_and_event_passes.sql
│       ├── middleware/             # auth (JWT/RBAC), originGuard, actionRateLimit, loginRateLimit, errorHandler, idempotency, validate
│       ├── services/               # Core logic written ONCE, shared by all roles:
│       │   ├── auditService.js     # Append-only audit trail, secret scrubbing & anomaly alerts
│       │   ├── authService.js      # Attendee-only signup, admin provisioning, login
│       │   ├── bookingService.js   # Exclusion-constraint bookings + room management
│       │   ├── eventBus.js         # Lightweight in-process SSE event emitter
│       │   ├── guestService.js     # Invitations, hashed tokens, encrypted expiring QR pass & check-in
│       │   ├── helpDeskService.js  # G Block department assignments & sharing guard
│       │   ├── qrService.js        # HMAC-SHA256 signed QR tokens + AES-256-GCM pass encryption
│       │   ├── registrationService.js # Slot/event capacity, duplicate guard, check-ins, .ics & CSV
│       │   ├── stallBillService.js # Server-quoted vendor bill QRs, preview, atomic pay & cancel
│       │   └── walletService.js    # Payment intents, append-only ledger, locks, stall/event redemption
│       ├── routes/                 # Split by user type:
│       │   ├── public/             # /api/health, /fest, /schedule, /map, /events/:id/register
│       │   ├── attendee/           # /api/attendee/wallet*, /registrations, /my-schedule*
│       │   ├── club/               # /api/club/overview, /bookings, /events, /redeem, /help-desk
│       │   ├── vendor/             # /api/vendor/stalls, /menu, /dashboard, /crowd-planner, /redeem
│       │   ├── guest/              # /api/guest/overview, /invite/:token, /invite/:token/respond
│       │   └── admin/              # /api/admin/overview, /live/*, /bookings, /rooms, /events, /guests, /sales, /users, /help-desk
│       └── scripts/                # Automated verification scripts (all clean up temp rows)
│           ├── testStage1.js       # QR crypto + DATE regression + live RBAC smoke tests
│           ├── testStage3Registrations.js # Last-seat race (closes when full), check-in, clash, .ics, CSV, RBAC
│           ├── testStage4Bookings.js      # Concurrent approvals, cross-midnight, rooms, RBAC
│           ├── testStage5Wallet.js        # Isolated schema security tests (double-scan, overspend, forge)
│           ├── testHelpDesk.js            # Room sharing conflict & server RBAC
│           ├── testAdminNoRegister.js     # Admin blocked from registering & personal schedule
│           ├── testVendorScope.js         # Vendor stall isolation, Crowd Planner PII check, event block
│           ├── testHelpAlertsAndIcc.js    # Dept logins, inter-dept requests, live counts, ICC RBAC & isolation
│           ├── testHappeningNow.js        # Overnight & exact boundaries, admin preview isolation, Featured RBAC
│           ├── testRoundChanges.js        # Double pay, unpaid/reused pass, Neon Party slots, co-host, closed, sales, vendor help removed
│           ├── testWaitTimes.js           # Menu wait estimates, RBAC & live SSE updates
│           ├── testNewFixes.js            # Campus-NAT login rate limit, help rules & paid registration QR
│           ├── testPolishFixes.js         # Seed notes cleanup, help scoping & cache invalidation
│           ├── testSecurityHardening.js   # Isolated schema: logout revoke, encrypted passes, audit, rate limits, origin guard, SQLi/XSS
│           ├── testBookingPublicEvents.js # Isolated schema: public events via room booking, fee approval & once-only refunds
│           └── testStage6.js              # Guest invites, QR check-in, live SSE metrics snapshot
└── client/
    ├── Dockerfile                  # Multi-stage Vite build -> Nginx 1.27 Alpine
    ├── nginx.conf                  # SPA fallback + /api proxy (SSE buffering off)
    ├── .dockerignore
    ├── public/
    │   ├── fonts/texgyreheros-bold.otf    # Self-hosted Helvetica Bold fallback
    │   ├── posters/*.svg                  # 27 original disco SVG posters (26 events + default-disco.svg)
    │   └── pearl-campus-map-v2.svg        # Unmodified interactive campus map SVG
    └── src/
        ├── App.jsx                 # Role-guarded router
        ├── shared/                 # API client, RoleTabs, Footer, DiscoBackdrop, QrDisplay/Scanner,
        │                           # BookingCalendar, BookingListPanel, ConcertLineup, EventCard, theme
        └── roles/                  # Organised by user type, one folder per page:
            ├── public/pages/       # HomePage/ (incl. DiscoMirrorball), SchedulePage/, MapPage/, EventDetailPage/, LoginPage/, NotFoundPage/
            ├── attendee/pages/     # AttendeeHomePage/, MySchedulePage/, MyPassesPage/, WalletPage/
            ├── club/pages/         # ClubHomePage/, ClubBookingsPage/, ClubEventsPage/, ClubRedeemPage/, HelpDeskPage/
            ├── vendor/pages/       # VendorHomePage/, VendorRedeemPage/, CrowdPlannerPage/
            ├── guest/pages/        # GuestHomePage/
            └── admin/pages/        # AdminHomePage/, AdminBookingsPage/, AdminEventsPage/, AdminGuestsPage/, AdminSalesPage/, AdminHelpDeskPage/
```

---

## Local Setup

### Option A — Full-Stack Docker Compose (Recommended when Docker is installed)

Serves the built React app and proxied API together at **`http://localhost:8080`**. PostgreSQL runs on the private Docker network only (**port `5432` is intentionally not published** so it never collides with a host PostgreSQL installation).

```powershell
# 1. Copy the root env template and replace placeholder passwords/secrets
Copy-Item .env.example .env

# 2. Build and start db -> migrate/seed (with restricted pearl_app role) -> api -> web
docker compose up --build
```

Startup order is enforced via health checks:
1. `db` starts (`postgres:17-alpine`) and waits for `pg_isready`.
2. `migrate` runs once as owner: applies migrations `001`–`016`, creates/updates the restricted `pearl_app` DB role (`applyAppRole.js`), and runs the idempotent `seed.js`.
3. `api` starts as the restricted `pearl_app` role (no DDL, no trigger changes, no `UPDATE`/`DELETE`/`TRUNCATE` on `wallet_ledger` or `audit_logs`, and no owner credentials in its environment) and passes `/api/health`.
4. `web` (Nginx) serves the built React app on `http://localhost:8080` and proxies `/api/` to `api:4000` with `proxy_buffering off` so live SSE updates stream instantly.

> **Note:** Docker was **not installed** in the build environment where these files were created, so `docker compose up --build` has not been executed end-to-end here yet.

---

### Option B — Local Non-Docker Setup (PostgreSQL 17 + Node)

1. Start PostgreSQL 17 (Windows PowerShell):
   ```powershell
   Start-Service postgresql-x64-17
   ```
2. Create database & role in `psql`:
   ```sql
   CREATE USER pearl WITH PASSWORD 'pearl_dev_password';
   CREATE DATABASE pearl_fest OWNER pearl;
   \c pearl_fest
   CREATE EXTENSION IF NOT EXISTS pgcrypto;
   CREATE EXTENSION IF NOT EXISTS btree_gist;
   ```
3. Run server & client locally:
   ```powershell
   # 1. Server env
   Copy-Item server\.env.example server\.env

   # 2. Install dependencies
   npm.cmd --prefix server install
   npm.cmd --prefix client install

   # 3. Run migrations (001–016) & idempotent seed data
   npm.cmd --prefix server run db:migrate
   npm.cmd --prefix server run db:seed

   # 4. (Optional hardening) Create restricted runtime role pearl_app once as postgres superuser:
   #    psql -U postgres -d pearl_fest -f server\src\db\setupAppRole.sql
   #    Then set MIGRATE_DATABASE_URL (owner) and DATABASE_URL (pearl_app) in server\.env.

   # 5. Start API (http://localhost:4000) and client (http://localhost:5173)
   npm.cmd --prefix server run dev
   npm.cmd --prefix client run dev
   ```

*(Use `npm.cmd` in PowerShell if execution policy blocks `npm.ps1`.)*

---

## Seed Data & Demo Logins

Every demo account uses fake seed data and password **`pearl2027`**.

| Role | Email | What is seeded |
|---|---|---|
| Admin | `admin@pearl.demo` | Full dashboard, live SSE metrics, bookings, rooms, events, guests, sales, accounts, help desk |
| Attendee | `attendee@pearl.demo` | Seeded with **₹500** mock wallet balance |
| Club (LSD) | `club@pearl.demo` | *Basement Rave* (₹100 entry fee), *Odyssey*, *Neon Party*, G Block `LSD` Help Desk |
| Club (DoRA) | `dora@pearl.demo` | *Casino Rooms* (play coupons only, no cash-out), *Escape Room*, *Tattoo Stall*, G Block `DoRA` Help Desk |
| Club (Cypher) | `cypher@pearl.demo` | *Floor Is Lava Cypher* (overnight) |
| Department (AnD) | `and@pearl.demo` | Arts & Deco Help Desk (`G-101`) |
| Department (Controlz) | `controlz@pearl.demo` | Controlz Help Desk (`G-107`) |
| Department (CRC) | `crc@pearl.demo` | Corroboration and Review Committee Help Desk (`G-111`) |
| Department (DePP) | `depp@pearl.demo` | Dept of Publicity & PR Help Desk (`G-106`) |
| Department (DoPE) | `dope@pearl.demo` | Dept of Professional Events Help Desk (`G-110`) |
| Department (DoPY) | `dopy@pearl.demo` | Dept of Photography Help Desk (`G-108`) |
| Department (DoSH) | `dosh@pearl.demo` | Dept of Sponsorship & Hospitality Help Desk (`G-102`) |
| Department (DoTA) | `dota@pearl.demo` | Dept of Technical Arts Help Desk (`G-103`) |
| Department (DoVE) | `dove@pearl.demo` | Dept of Visual Effects Help Desk (`G-109`) |
| Department (EC) | `ec@pearl.demo` | Election Commission Help Desk (`G-112`) |
| Department (SUC) | `suc@pearl.demo` | Students Union Council Help Desk (`G-113`) |
| Vendors (1–6) | `vendor@pearl.demo` … `vendor6@pearl.demo` | `stall-1` *Mirrorball Momos* through `stall-6` *Neon Shakes* (₹ prices) |

Fest dates default to **22–24 January 2027** (`demo_mode = TRUE` so bookings, check-ins, and wallet flows are demoable before those dates). 20 club records are seeded (the 19 listed clubs/departments plus `pearl-core` for the three Lib Lawns concerts).

---

## Demo payments and event passes

- **Paid event.** Sign in as an attendee and open Basement Rave from the schedule. Select **Register & pay ₹100 from wallet** after filling in the form. Registration and the debit succeed together. The new balance and the debit appear under **Wallet**. An existing unpaid registration can still be paid under **My Passes**.
- **Event pass.** Open **View saved event passes** from the wallet, or go directly to **My Passes**. The attendee pass has no clock cutoff, so a delay does not require a fresh QR. The door still checks the event, slot, registration and payment status, and previous check-ins. Open **My Passes** online once to save the QR on that device for offline display. Door verification needs the API.
- **Food stall.** In a separate browser profile, sign in as `vendor@pearl.demo`. Under **Accept Payment**, select items and generate a bill QR. On the attendee side, use **Wallet → Pay a food stall** to scan it or paste the bill code. Review the items and confirm payment. The attendee sees the debit and the vendor sees payment received and the completed sale. Each bill can be paid once or cancelled before payment.
- **Demo setup.** Use a secure site (HTTPS) to scan from a phone. On localhost, you can test without a camera by copying the bill code between the two browser sessions. Use only the mock balance and seeded accounts.

Run `npm.cmd --prefix server run db:migrate` when updating an existing native setup. If you use the restricted database user, reapply the app-role grants after migrating so it can access the new bill table.

## Running Tests

```powershell
# Run with API server running on http://localhost:4000:
node server/src/scripts/testStage1.js --live
node server/src/scripts/testHelpDesk.js
node server/src/scripts/testStage3Registrations.js

# Self-contained tests (manage their own ephemeral server or isolated schema):
node server/src/scripts/testStage4Bookings.js
node server/src/scripts/testStage5Wallet.js        # isolated pearl_test_s5 schema
node server/src/scripts/testStage6.js
node server/src/scripts/testAdminNoRegister.js
node server/src/scripts/testVendorScope.js
node server/src/scripts/testWaitTimes.js
node server/src/scripts/testNewFixes.js
node server/src/scripts/testPolishFixes.js
node server/src/scripts/testHelpAlertsAndIcc.js
node server/src/scripts/testHappeningNow.js
node server/src/scripts/testRoundChanges.js
node server/src/scripts/testSecurityHardening.js   # isolated pearl_test_sec schema
node server/src/scripts/testBookingPublicEvents.js # isolated pearl_test_bpe schema
```

All tests clean up their own temporary business rows; isolated-schema tests (`testStage5Wallet`, `testSecurityHardening`, `testBookingPublicEvents`) leave `public` completely untouched (`audit_logs` is append-only by DB trigger for live tests).

---

## Docs

- **Architecture (diagram, DB schema, tech choices):** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **One-page Security & Failure Note:** [`docs/SECURITY_AND_FAILURE.md`](docs/SECURITY_AND_FAILURE.md)
- **5-minute Pitch Outline:** [`docs/PITCH_OUTLINE.md`](docs/PITCH_OUTLINE.md)
- **Prompt & Workflow Log:** [`docs/AI_LOG.md`](docs/AI_LOG.md)

---

## AI Disclosure & Chat Links

**AI tools wrote the application code, tests, scripts, and documentation in this repository from the user's prompts.** Nothing in this codebase is claimed to be hand-written without AI assistance.

- Every prompt submitted, the AI agent's plan, files changed, test output, failures encountered, and fixes applied are recorded verbatim in **[`docs/AI_LOG.md`](docs/AI_LOG.md)**.
- The user directed product requirements, architecture choices, campus rules, design feedback, manual verification on Windows/PostgreSQL, and security/audit requests.
- **Chat links:**
  - **Antigravity conversation ID:** `2eb84a38-367b-4481-8e68-10a59a2a7cf9`
  - **Claude chat:** https://claude.ai/share/2997bc05-a67d-4379-9a35-671419eb08bc
