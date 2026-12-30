# PEARL 2027 — BITS Pilani Hyderabad Fest Platform

A PERN-stack (PostgreSQL, Express, React, Node) platform built for the **DADU Hackathon (2nd Semester 2026–27)** to run the multi-day **PEARL** campus fest across attendees, clubs, food vendors, guests/performers, and admins.

> **Mock payments & fake seed data only.** No real money or personal data is used.

---

## Folder Map

```text
dadu/
├── docker-compose.yml              # Optional PostgreSQL 17 container
├── .env.example                    # Docker Compose env defaults
├── pearl-campus-map-v2.svg         # Source campus map SVG (venue-* and stall-* IDs)
├── docs/
│   ├── AI_LOG.md                   # Verbatim prompt & workflow log
│   ├── ARCHITECTURE.md             # System diagram, DB schema, tech choices & reasons
│   ├── SECURITY_AND_FAILURE.md     # One-page security & failure note
│   └── PITCH_OUTLINE.md            # 5-minute pitch outline
├── server/
│   ├── .env.example
│   └── src/
│       ├── index.js                # HTTP entry & graceful shutdown
│       ├── app.js                  # Express factory (helmet, CORS, cookies, routes)
│       ├── config/env.js           # Environment loading & validation
│       ├── db/
│       │   ├── pool.js             # pg Pool, YYYY-MM-DD DATE parser, withTransaction
│       │   ├── migrate.js          # Idempotent SQL migration runner
│       │   ├── seed.js             # Idempotent fest seed (22–24 Jan 2027, fake data)
│       │   └── migrations/
│       │       ├── 001_initial_schema.sql
│       │       ├── 002_department_help_desk.sql
│       │       ├── 003_help_desk_contacts.sql
│       │       ├── 004_venue_active_flag.sql
│       │       ├── 005_registration_pass_jti.sql
│       │       └── 006_guest_pass_token.sql
│       ├── middleware/             # auth (JWT/RBAC), errorHandler, idempotency, validate
│       ├── services/               # Core logic written ONCE, shared by all roles:
│       │   ├── authService.js      # Attendee-only signup, admin provisioning, login
│       │   ├── bookingService.js   # Exclusion-constraint bookings + room management
│       │   ├── eventBus.js         # Lightweight in-process SSE event emitter
│       │   ├── guestService.js     # Invitations, hashed tokens, QR pass & check-in
│       │   ├── helpDeskService.js  # G Block department assignments & sharing guard
│       │   ├── qrService.js        # HMAC-SHA256 signed QR tokens + max-amount approval
│       │   ├── registrationService.js # Waitlist, duplicate guard, check-ins, .ics & CSV
│       │   └── walletService.js    # Append-only ledger, locks, stall/event redemption
│       ├── routes/                 # Split by user type:
│       │   ├── public/             # /api/health, /fest, /schedule, /map, /events/:id/register
│       │   ├── attendee/           # /api/attendee/wallet*, /registrations, /my-schedule*
│       │   ├── club/               # /api/club/overview, /bookings, /events, /redeem, /help-desk
│       │   ├── vendor/             # /api/vendor/stalls, /menu, /dashboard, /crowd-planner, /redeem
│       │   ├── guest/              # /api/guest/overview, /invite/:token, /invite/:token/respond
│       │   └── admin/              # /api/admin/overview, /live/*, /bookings, /rooms, /events, /guests, /sales, /users, /help-desk
│       └── scripts/                # Automated verification scripts (all clean up temp rows)
│           ├── testStage1.js       # QR crypto + DATE regression + live RBAC smoke tests
│           ├── testStage3Registrations.js # Last-seat race, waitlist, check-in, clash, .ics, CSV, RBAC
│           ├── testStage4Bookings.js      # Concurrent approvals, cross-midnight, rooms, RBAC
│           ├── testStage5Wallet.js        # Isolated schema security tests (double-scan, overspend, forge)
│           ├── testHelpDesk.js            # Room sharing conflict & server RBAC
│           ├── testAdminNoRegister.js     # Admin blocked from registering & personal schedule
│           ├── testVendorScope.js         # Vendor stall isolation, Crowd Planner PII check, event block
│           └── testStage6.js              # Guest invites, QR check-in, live SSE metrics snapshot
└── client/
    ├── public/
    │   ├── fonts/texgyreheros-bold.otf    # Self-hosted Helvetica Bold fallback
    │   ├── posters/*.svg                  # 26 original disco event posters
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

### Option A — Local PostgreSQL 17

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

### Option B — Docker Compose

```bash
cp .env.example .env
docker compose up -d
```

### Run Server & Client

```powershell
# 1. Server env
Copy-Item server\.env.example server\.env

# 2. Install dependencies
npm.cmd --prefix server install
npm.cmd --prefix client install

# 3. Run migrations (001–006) & idempotent seed data
npm.cmd --prefix server run db:migrate
npm.cmd --prefix server run db:seed

# 4. Start API (http://localhost:4000) and client (http://localhost:5173)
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
| Club (LSD) | `club@pearl.demo` | *Basement Rave* (₹100 entry fee), *Odyssey*, *Neon Party* |
| Club (DoRA) | `dora@pearl.demo` | *Casino Rooms* (play coupons only, no cash-out), *Escape Room*, *Tattoo Stall* |
| Club (Cypher) | `cypher@pearl.demo` | *Floor Is Lava Cypher* (overnight) |
| Vendors (1–6) | `vendor@pearl.demo` … `vendor6@pearl.demo` | `stall-1` *Mirrorball Momos* through `stall-6` *Neon Shakes* (₹ prices) |

Fest dates default to **22–24 January 2027** (`demo_mode = TRUE` so bookings, check-ins, and wallet flows are demoable before those dates). 20 club records are seeded (the 19 listed clubs/departments plus `pearl-core` for the three Lib Lawns concerts).

---

## Running Tests

```powershell
# Run with API server running on http://localhost:4000 (for Stage 1 --live & Help Desk):
node server/src/scripts/testStage1.js --live
node server/src/scripts/testHelpDesk.js

# Self-contained tests (manage their own ephemeral server or isolated schema):
node server/src/scripts/testStage3Registrations.js
node server/src/scripts/testStage4Bookings.js
node server/src/scripts/testStage5Wallet.js   # runs in isolated pearl_test_s5 schema
node server/src/scripts/testAdminNoRegister.js
node server/src/scripts/testVendorScope.js
node server/src/scripts/testStage6.js
```

All tests clean up their own temporary data; `testStage5Wallet.js` leaves `public.wallet_ledger` completely untouched.

---

## Docs

- **Architecture (diagram, DB schema, tech choices):** [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md)
- **One-page Security & Failure Note:** [`docs/SECURITY_AND_FAILURE.md`](docs/SECURITY_AND_FAILURE.md)
- **5-minute Pitch Outline:** [`docs/PITCH_OUTLINE.md`](docs/PITCH_OUTLINE.md)
- **Prompt & Workflow Log:** [`docs/AI_LOG.md`](docs/AI_LOG.md)

---

## AI Disclosure & Chat Links

This project was built iteratively with an AI coding assistant under strict human direction and review:

- Every prompt submitted, the agent's plan, files changed, failures encountered, and fixes applied are recorded verbatim in **[`docs/AI_LOG.md`](docs/AI_LOG.md)**.
- Core business logic (exclusion-constraint booking, append-only wallet ledger, HMAC-SHA256 QR verification, waitlist locking, guest pass check-in, and server-side RBAC) was written directly in this repository without third-party SaaS auth or payment SDKs.
- **Chat links:**
  - *Add any public/shareable Antigravity or external AI chat URLs here before final submission.*
  - *(No external web-chat URLs are currently saved inside this repository; all conversation prompts and actions are tracked in `docs/AI_LOG.md`.)*
