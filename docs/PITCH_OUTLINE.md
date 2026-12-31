# PEARL 2027 — 5-Minute Pitch Outline

### 1. The Problem (0:00 – 0:45)
- Running a multi-day campus fest at BITS Pilani Hyderabad normally means **spreadsheets, Google Forms, paper coupons, and dozens of WhatsApp groups**.
- Common failures: double-booked auditoriums, forged or double-spent food coupons, manual headcounts, scattered guest logistics, and organisers guessing stock levels for food stalls.

### 2. Our Solution — One Platform for Every Role (0:45 – 1:45)
- **PEARL 2027** is a single mobile-first PERN platform tailored for **5 user types**: Attendees, Clubs, Food Vendors, Guests/Performers, and Admins.
- Wrapped in an original **house-party disco** design system (Helvetica Bold, WCAG AA solid panels, 3D hanging mirrorball canvas, interactive `pearl-campus-map-v2.svg`, 26 original SVG event posters).
- **Strict role separation:** Admins run approvals and operations (cannot register as attendees); vendors run stalls and view a PII-free Crowd Planner (cannot register for events).

### 3. Live Demo Walkthrough (1:45 – 3:30)
1. **Opening & Discovery (`/` → `/schedule` → `/map`):** Show the 3D mirrorball, **9 PM – midnight** concert lineup with Day 3 headliner largest, Day 1/2/3 venue timeline with overnight events, and tapping a venue/stall on the interactive SVG map.
2. **Room Booking (`/club/bookings` → `/admin/bookings`):** Show club request → admin approval, calendar conflict detection backed by a Postgres exclusion constraint, and **Room list** vs. **Book a room** sub-tabs.
3. **Coupon Wallet & Stall Bill QR (`/vendor/redeem` → `/attendee/wallet`):** Vendor selects items on `/vendor/redeem` and generates a bill QR (`stall-order:…`) with the server-computed total; attendee opens **Wallet → Pay a food stall**, scans (or pastes) it, reviews the items and total, and confirms payment. Locking the bill row and linking it uniquely to one order guarantees the bill cannot be charged twice (same buyer replays safely; another buyer gets `409`), while the Vendor page shows payment received and updates **Orders Today**, **Sales Today**, and **Top-Selling Items**.
4. **Registrations & Passes (`/events/:slug` → `/attendee/passes` → `/club/events`):** Show duplicate block, registrations closing when full, offline-cached QR pass, per-session check-in, and live CSV export.
5. **Guests & Live Admin Dashboard (`/admin/guests` → `/admin`):** Register/invite a performer, open `/guest?invite=...` showing logistics + QR pass, scan check-in, and watch **Live Footfall**, **Sales**, and **Pending Approvals** update on `/admin` without refreshing.

### 4. Impact & Engineering Depth (3:30 – 4:25)
- Zero spreadsheets for bookings, registrations, G Block Help Desk (`13` bodies incl. multi-contact SUC/CRC/EC), or stall accounting.
- Real concurrency and fraud guarantees verified by **16 automated test scripts** covering parallel approvals, last-seat races, double-scans, forged QRs, parallel overspend, cross-stall isolation, and PII-free vendor planning.
- Designed for **weak campus networks**: offline-cached QR passes, idempotent retries, and camera + paste fallback.

### 5. What's Next (4:25 – 5:00)
- **Production hardening:** Distributed Redis-backed rate limiting, Redis-backed pub/sub SSE for multi-instance horizontal scaling, and real UPI/payment gateway sandbox integration.
- **Automated emails/SMS:** Hook guest invitation links, cancellation/refund updates, and announcements to institutional email/WhatsApp notifications.
- **Analytics & accessibility:** Post-fest club finance settlement exports, crowd heatmaps over the campus SVG, and PWA service-worker caching.
