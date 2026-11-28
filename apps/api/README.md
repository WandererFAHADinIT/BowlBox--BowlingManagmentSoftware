# BowlBox API

The Express + TypeScript API for BowlBox. It uses PostgreSQL through Prisma ORM and
shares its request/response contracts and validation schemas with `@bowlbox/shared`.

## API Capabilities & Endpoints

### Public & Customer Endpoints
- `GET /api/health` — API service health probe.
- `GET /api/venue` — Fetch demo venue settings, active lanes, pricing, and shoe inventory.
- `GET /api/availability?date=YYYY-MM-DD` — Live lane availability grid with lazy hold expiration.
- `POST /api/bookings/holds` — Transactional booking hold creation with shoe inventory reservation.
- `GET /api/bookings/:id` — Booking details lookup with immutable price snapshot.
- `POST /api/bookings/:id/checkout` — Initiate/resume pending payment for held booking.
- `GET /api/payments/:id` — Payment status lookup.
- `POST /api/payments/:id/simulate` — Complete simulated payment (`succeed`, `fail`, `cancel`).

### Customer Walk-in Payment Endpoints (Tokenized)
- `GET /api/walk-in-payments/:token` — PII-minimized walk-in booking details for customer checkout.
- `POST /api/walk-in-payments/:token/checkout` — Initiate or resume pending walk-in payment.
- `POST /api/walk-in-payments/:token/payments/:paymentId/simulate` — Complete walk-in online payment.

### Staff Authentication & Identity (`/api/staff/auth`)
- `POST /api/staff/auth/login` — Staff login (scrypt password hash, rate limiting, session cookie).
- `GET /api/staff/auth/me` — Current authenticated staff identity, role, and permissions.
- `POST /api/staff/auth/logout` — Idempotent session revocation.

### Staff Dashboard & Analytics (`/api/staff`)
- `GET /api/staff/dashboard` — Real-time operational overview, booking channel breakdown, floor plan status, and revenue (requires `bookings.view`).
- `GET /api/staff/reports` — Multi-dimensional operational reports across date ranges: booking stats, channel revenue reconciliation, and lane utilization (requires `reports.view`).
- `GET /api/staff/audit` — Paginated append-only audit trail with date, action, and entity filters (requires `audit.view`).

### Staff Lane Operations (`/api/staff/lanes`)
- `GET /api/staff/lanes` — All 4 lanes with effective operational states, active blocks, and upcoming blocks (requires `lanes.view`).
- `POST /api/staff/lanes/:laneId/blocks` — Schedule cleaning or maintenance lane block (requires `lanes.manage`).
- `POST /api/staff/lanes/:laneId/blocks/:blockId/end` — End active lane block early (requires `lanes.manage`).
- `PATCH /api/staff/lanes/:laneId/status` — Set lane status (`active`, `maintenance`, `inactive`) (requires `lanes.manage`).

### Staff Bookings & Lifecycle Operations (`/api/staff/bookings`)
- `GET /api/staff/bookings` — Filterable bookings list with status, customer, shoe state, and lane (requires `bookings.view`).
- `POST /api/staff/bookings/:bookingId/check-in` — Check in customer upon venue arrival (`confirmed` -> `checked_in`) (requires `bookings.transition`).
- `POST /api/staff/bookings/:bookingId/start` — Start bowling session (`checked_in` -> `in_progress`, records `actualStartAt`) (requires `bookings.transition`).
- `POST /api/staff/bookings/:bookingId/complete` — Complete session (`in_progress` -> `completed`, records `actualEndAt`) (requires `bookings.transition`).
- `POST /api/staff/bookings/:bookingId/cancel` — Cancel booking with audit reason (requires `bookings.transition`).
- `POST /api/staff/bookings/:bookingId/no-show` — Mark booking as no-show (requires `bookings.transition`).
- `POST /api/staff/bookings/:bookingId/shoes/issue` — Mark reserved shoes as checked out (requires `bookings.transition`).
- `POST /api/staff/bookings/:bookingId/shoes/return` — Mark checked out shoes as returned (requires `bookings.transition`).

### Staff Walk-In & Cash Settlement
- `POST /api/staff/bookings/walk-ins` — Create immediate or scheduled walk-in booking (requires `bookings.manage`).
- `GET /api/staff/bookings/walk-ins` — List walk-ins eligible for payment (requires `payments.cash`).
- `POST /api/staff/bookings/walk-ins/:bookingId/cash-payments` — Record physical cash collection (requires `payments.cash`).
- `POST /api/staff/bookings/walk-ins/:bookingId/cancel-pending-payment` — Cancel pending online payment to unblock cash collection (requires `payments.cash`).

### Staff User Management (`/api/staff/users`)
- `GET /api/staff/users` — List staff accounts (requires `staff.view`).
- `POST /api/staff/users` — Create staff account (manager, receptionist, staff) (requires `staff.manage`).
- `PATCH /api/staff/users/:id` — Update staff role or active status with last-manager safety (requires `staff.manage`).

---

## Migration Ordering

Prisma applies migrations in lexicographic folder-name order:

1. `20261113000000_init` — Venues, lanes, bookings, shoe inventory, initial schema.
2. `20261114000000_expand_booking_status_enum` — Expansion of booking lifecycle states.
3. `20261114000100_update_lane_overlap_constraint` — GiST partial exclusion constraint (`bookings_lane_no_overlap`).
4. `20261115000000_add_booking_snapshots_and_payments` — Immutable price snapshots and payment records.
5. `20261116000000_add_staff_auth_and_audit` — Staff users, sessions, roles, and audit trail.
6. `20261117000000_prevent_audit_truncate` — PostgreSQL database trigger blocking `TRUNCATE` on `audit_events`.
7. `20261118000000_add_lane_blocks` — Timed lane maintenance and cleaning blocks.
8. `20261119000000_add_walk_in_bookings` — Staff walk-in booking source, start modes, and creator references.
9. `20261120000000_add_booking_actual_times` — Actual start and completion timestamps (`actualStartAt`, `actualEndAt`).

---

## Environment Variables

| Variable | Required | Default | Description |
| :--- | :--- | :--- | :--- |
| `DATABASE_URL` | Yes | none | PostgreSQL connection string |
| `PORT` | No | `4000` | API port |
| `NODE_ENV` | No | `development` | Runtime environment (`development`, `test`, `production`) |
| `DEMO_VENUE_ID` | No | `bowlbox-demo` | Venue ID used by the demo endpoints |
| `TRUSTED_WEB_ORIGIN` | Prod yes | `http://localhost:5173` | Allowed Web Origin for state-changing staff requests |
| `STAFF_SESSION_TTL_MINUTES` | No | `720` | Staff session lifetime (minutes) |
| `WALK_IN_PAYMENT_TOKEN_SECRET` | Prod yes | dev fallback | HMAC secret for customer walk-in payment links (min 32 chars) |
| `STAFF_BOOTSTRAP_EMAIL` | No | none | First manager email for seed script |
| `STAFF_BOOTSTRAP_PASSWORD` | No | none | First manager password (min 12 chars) |
| `STAFF_BOOTSTRAP_NAME` | No | `Venue Manager` | First manager display name |
