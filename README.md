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
│       │       ├── 006_guest_pass_token.sql
│       │       ├── 007_registration_payment.sql
│       │       ├── 008_help_requests.sql
│       │       ├── 009_menu_wait_time.sql
│       │       ├── 010_help_requests_and_icc.sql
│       │       ├── 011_events_featured.sql
│       │       ├── 012_club_help_requests.sql
│       │       └── 013_cohosts_slots_neon_party.sql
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
│           ├── testHelpAlertsAndIcc.js    # Dept logins, inter-dept requests, live counts, ICC RBAC & isolation
│           ├── testHappeningNow.js        # Overnight & exact boundaries, admin preview isolation, Featured RBAC
│           ├── testRoundChanges.js        # Double pay, unpaid/reused pass, Neon Party slots, co-host, closed, sales, vendor help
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

**AI tools wrote the application code, tests, scripts, and documentation in this repository from the user's prompts.** Nothing in this codebase is claimed to be hand-written without AI assistance.

- Every prompt submitted, the AI agent's plan, files changed, test output, failures encountered, and fixes applied are recorded verbatim in **[`docs/AI_LOG.md`](docs/AI_LOG.md)**.
- The user directed product requirements, architecture choices, campus rules, design feedback, manual verification on Windows/PostgreSQL, and security/audit requests.
- **Chat links:**
  - *Add any public/shareable AI chat URLs here before final submission.*
  - *(No external web-chat URLs are currently stored inside this repository; all prompts and changes are tracked in `docs/AI_LOG.md`.)*
