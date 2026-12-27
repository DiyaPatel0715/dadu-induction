# PEARL 2027 — BITS Pilani Hyderabad Fest Platform

A PERN-stack (PostgreSQL, Express, React, Node) platform built for the **DADU Hackathon (2nd Semester 2026–27)** to run the multi-day **PEARL** campus fest across attendees, clubs, food vendors, guests/performers, and admins.

> **Mock payments & fake seed data only.** No real money or personal data is used.
> **AI disclosure:** All prompts, plans, changes, failures, and fixes are logged verbatim in [`docs/AI_LOG.md`](docs/AI_LOG.md).

---

## Folder Map

```text
dadu/
├── docker-compose.yml            # PostgreSQL 17 container (optional)
├── .env.example                  # Docker Compose env defaults
├── pearl-campus-map-v2.svg       # Source campus map SVG (venue-* and stall-* IDs)
├── docs/
│   └── AI_LOG.md                 # Verbatim prompt & workflow log
├── server/
│   ├── .env.example
│   └── src/
│       ├── index.js              # HTTP entry & graceful shutdown
│       ├── app.js                # Express factory (CORS, helmet, cookies, routes)
│       ├── config/env.js         # Environment validation
│       ├── db/
│       │   ├── pool.js           # pg Pool + withTransaction helper
│       │   ├── migrate.js        # Idempotent SQL migration runner
│       │   ├── seed.js           # Idempotent fest seed (22–24 Jan 2027)
│       │   └── migrations/
│       │       └── 001_initial_schema.sql
│       ├── middleware/           # auth (JWT/RBAC), errorHandler, idempotency, validate
│       ├── services/             # Core logic written ONCE, shared by all roles:
│       │   ├── authService.js    # Attendee-only signup, admin provisioning, login
│       │   ├── qrService.js      # HMAC-SHA256 signed QR tokens + buyer-approved max amount
│       │   ├── walletService.js  # Append-only ledger, locks, stall & paid-event redemption
│       │   ├── bookingService.js # Postgres EXCLUDE constraint bookings + D Block guard
│       │   └── registrationService.js # Duplicate-blocked regs, waitlist, per-session check-ins
│       ├── routes/               # Split by user type:
│       │   ├── public/           # /api/health, /api/fest, /api/clubs, /api/auth/*
│       │   ├── attendee/         # /api/attendee/*
│       │   ├── club/             # /api/club/*
│       │   ├── vendor/           # /api/vendor/*
│       │   ├── guest/            # /api/guest/*
│       │   └── admin/            # /api/admin/* (incl. POST /api/admin/users)
│       └── scripts/
│           └── testStage1.js     # QR crypto unit tests + live RBAC smoke tests
└── client/
    ├── .env.example
    ├── public/pearl-campus-map-v2.svg
    └── src/
        ├── main.jsx
        ├── App.jsx               # Role-guarded router
        ├── shared/               # API client, NavBar, ProtectedRoute, useAuth, theme tokens
        └── roles/                # Organised by user type, one folder per page:
            ├── public/pages/     # HomePage/, LoginPage/
            ├── attendee/pages/   # AttendeeHomePage/
            ├── club/pages/       # ClubHomePage/
            ├── vendor/pages/     # VendorHomePage/
            ├── guest/pages/      # GuestHomePage/
            └── admin/pages/      # AdminHomePage/
```

---

## Local Setup

### Option A — Local PostgreSQL 17 (detected on this machine)

1. Start the PostgreSQL 17 Windows service (if not already running):
   ```powershell
   Start-Service postgresql-x64-17
   ```
   *(Or open `services.msc` → start **postgresql-x64-17**.)*
2. Create the database & role in `psql`:
   ```sql
   CREATE USER pearl WITH PASSWORD 'pearl_dev_password';
   CREATE DATABASE pearl_fest OWNER pearl;
   \c pearl_fest
   CREATE EXTENSION IF NOT EXISTS pgcrypto;
   CREATE EXTENSION IF NOT EXISTS btree_gist;
   ```
   *(If you use your existing `postgres` superuser instead, update `DATABASE_URL` in `server/.env`.)*

### Option B — Docker Compose

```bash
cp .env.example .env
docker compose up -d
```

### Run Server & Client

```powershell
# 1. Server env
Copy-Item server\.env.example server\.env

# 2. Install dependencies (if not already installed)
npm --prefix server install
npm --prefix client install

# 3. Migrate & seed database (idempotent)
npm --prefix server run db:migrate
npm --prefix server run db:seed

# 4. Start API (http://localhost:4000) and Web app (http://localhost:5173)
npm --prefix server run dev
npm --prefix client run dev
```

*(Note: if PowerShell blocks `npm.ps1`, use `npm.cmd` instead.)*

---

## Demo Logins (all fake seed data)

Password for every demo account: **`pearl2027`**

| Role | Email | Notes |
|---|---|---|
| Admin | `admin@pearl.demo` | Full access, can create club/vendor/admin accounts |
| Attendee | `attendee@pearl.demo` | Seeded with **₹500** mock wallet balance |
| Club (LSD) | `club@pearl.demo` | Owns *Basement Rave* (₹100 entry fee), *Odyssey*, *Neon Party* |
| Club (DoRA) | `dora@pearl.demo` | Owns *Casino Rooms* (play coupons only, no cash-out), *Escape Room*, *Tattoo Stall* |
| Club (Cypher) | `cypher@pearl.demo` | Owns *Floor Is Lava Cypher* (overnight) |
| Vendors (1–6) | `vendor@pearl.demo` … `vendor6@pearl.demo` | Stalls `stall-1` to `stall-6` |

## Testing Stage 1

```powershell
# Unit tests (no DB required)
npm.cmd --prefix server run test:stage1

# Live RBAC & API tests (with server running & DB migrated/seeded)
node server/src/scripts/testStage1.js --live
```

## Stage Progress

- **Stage 1 (Done):** Schema, seed (exact `pearl-campus-map-v2.svg` IDs, D Block sub-rooms, 22–24 Jan 2027), auth (HttpOnly JWT cookie), attendee-only public signup, admin account provisioning, RBAC middleware, core services, role-organised React shell.
- **Stage 2–6 (Pending):** Disco hero & posters, schedule & interactive SVG map, registrations/waitlist/My Schedule/offline passes, room booking UI & concurrency test, wallet/stalls/paid-event QR redemption UI, guests/admin SSE dashboard & docs.
