# BowlBox

BowlBox is a modern bowling center management and booking system designed for high concurrency, operational clarity, and immersive presentation.

The project combines an interactive 3D WebGL customer landing experience, a transactional online booking engine with real-time lane holds and PostgreSQL exclusion constraints, and a full-featured staff back-office management console ("Neon After Dark — Operational Edition").

---

## Portfolio & Architecture Overview

BowlBox is architected as an npm workspace monorepo:

```text
bowlbox/
  apps/
    web/            React 19 + TypeScript + Vite frontend
                    - Marketing homepage with interactive Three.js 3D hero journey
                    - Customer booking interface (real-time grid, hold timer, shoe rental, checkout simulation)
                    - Customer walk-in online payment portal (/pay/:token)
                    - Staff back-office console (/staff/*) with role-based navigation and route guards
    api/            Express + TypeScript backend
                    - PostgreSQL with Prisma ORM
                    - btree_gist exclusion constraints for overlap prevention
                    - Transactional booking holds & shoe inventory reservations
                    - In-process background hold expiry worker
                    - Scrypt password hashing & opaque SHA-256 session tokens
                    - Append-only PostgreSQL audit log protected by database triggers
                    - Simulated online payment gateway & cash settlement
  packages/
    shared/         Shared TypeScript source package
                    - Zod validation schemas & TypeScript type inference
                    - Booking grid generation & timezone calculations (Asia/Karachi)
                    - Centralized demo venue configuration (demoVenue)
                    - Role-based permission definitions & route contracts
```

---


## Application Showcase

| 3D Hero Experience | Customer Booking Flow |
| :---: | :---: |
| ![Homepage 3D Experience](docs/screenshots/homepage.png) | ![Customer Booking](docs/screenshots/booking.png) |
| *Scroll-driven Three.js cinematic camera journey* | *Live availability grid, holds, and shoe rental* |

| Staff Operations Dashboard | Bookings & Floor Management |
| :---: | :---: |
| ![Staff Dashboard](docs/screenshots/staff-dashboard.png) | ![Staff Operations](docs/screenshots/staff-operations.png) |
| *Operational metrics, 4-lane status, and revenue* | *Session transitions, shoe tracking, and lane blocks* |

---


## Completed Capabilities

### Customer Experience (Phases 1A–1G, 4D, 4G)
- **Interactive 3D Hero World (Three.js)**: A scroll-driven Catmull-Rom spline camera flight transporting the user from an exterior midnight architectural courtyard through a glass portal into a detailed four-lane bowling alley with real-time materials, pin racks, and ambient amber/orange neon lighting.
- **Real-Time Booking Flow (`/book`)**: Customers select dates inside a 7-day rolling window, choose from generated 35-minute start times (30 min play + 5 min turnover), pick an available lane (Lanes 1–4), specify bowlers (up to 6 per lane), and configure shoe rentals with individual sizing.
- **Transactional Booking Holds**: Reserving a slot creates an atomic 10-minute hold with server-calculated price snapshots and reservations against shoe inventory. Overlapping holds and bookings on the same lane are blocked at the database level.
- **Simulated Payment Gateway**: Initiates checkout with an immutable price snapshot, allowing customers to simulate `succeed`, `fail`, or `cancel` outcomes. Successful payments atomically confirm bookings; expired holds automatically release reserved shoe stock.
- **Confirmed Booking Summary**: Displays booking details, assigned lane, session times, shoe summary, and payment receipt.

### Staff Console & Operations (Phases 2B–2G, 4A–4F)
- **Role-Based Authentication (`/staff/login`)**: Three distinct staff roles (`manager`, `receptionist`, `staff`) with granular permission sets (`bookings.view`, `bookings.manage`, `bookings.transition`, `payments.cash`, `lanes.view`, `lanes.manage`, `reports.view`, `audit.view`, `staff.manage`). Protected by HTTP-only session cookies and CSRF-resistant `Origin` validation.
- **Operational Dashboard (`/staff`)**: Real-time operational overview with today's date, total bookings, intake channel breakdown (`online` vs `walk_in`), lifecycle status counts, revenue reconciliation (manager-only, cash vs online), and 4-lane floor plan status cards.
- **Lane Operations (`/staff/lanes`)**: Visual floor management of all 4 lanes. Displays effective states (`available`, `occupied`, `cleaning`, `maintenance`, `inactive`). Managers can schedule timed cleaning or maintenance blocks with row-level locks, end active blocks early, or toggle lane service status.
- **Walk-in Intake (`/staff/walk-ins`)**: Rapid intake desk for walk-in guests. Supports immediate play sessions or scheduled grid slots. Bypasses online hold timers to directly commit confirmed bookings with shoe inventory allocations.
- **Cash Desk (`/staff/cash`)**: Front-desk cash collection for walk-in bookings. Charges the booking's immutable price snapshot, creates an idempotent `cash` payment record, and logs an append-only audit event. Also supports generating secure walk-in customer online payment links (`/pay/:token`) and cancelling pending online payments.
- **Customer Walk-In Online Payments (`/pay/:token`)**: HMAC-SHA256 signed, expiring bearer tokens that allow walk-in guests to pay online via mobile device. Enforces strict PII minimization (exposing only first/last name, never phone, email, or staff notes) and serializes with front-desk cash collection.
- **Bookings Roster & Lifecycle (`/staff/bookings`)**: Comprehensive operational roster for today's and upcoming sessions. Supports status transitions (`confirmed` -> `checked_in` -> `in_progress` -> `completed` / `cancelled` / `no_show`), shoe checkout/return tracking, and lane assignment visibility.
- **Reports & Analytics (`/staff/reports`)**: Multi-dimensional operational reporting across customizable date ranges. Includes Booking Statistics (totals, party sizes, intake channels), Financial Revenue Reconciliation (gross totals, cash vs online breakdown), and Lane Utilization metrics (operating hours, played minutes, turnover).
- **Append-Only Audit Log (`/staff/audit`)**: Tamper-resistant compliance log recording all system events (staff logins, logouts, lane status adjustments, maintenance blocks, cash payments, user changes). Protected by PostgreSQL triggers that reject `UPDATE`, `DELETE`, and `TRUNCATE`. Filterable by date, action type, and entity ID with expandable JSON payload inspection.
- **Team Management (`/staff/users`)**: Manager-only interface to invite staff members, update roles, and deactivate accounts. Enforces safety invariants: managers cannot deactivate themselves, and the venue must always retain at least one active manager.

---

## Technology Stack

- **Frontend**: React 19, TypeScript 5.8, Vite 8, React Router 7, Three.js 0.182, Lucide React / SVG icons, CSS Custom Properties (Tokens).
- **Backend**: Node.js (v20+ / v22+ / v24+), Express 4, TypeScript, Prisma ORM 6, `@prisma/config`.
- **Database**: PostgreSQL 16+ (tested on PostgreSQL 18) with `btree_gist` extension for GiST exclusion constraints.
- **Testing & Verification**:
  - `Node.js Test Runner` (`node --test`) for `@bowlbox/shared` contracts and `@bowlbox/api` integration tests.
  - `Vitest` with React Testing Library and JSDOM for `@bowlbox/web` component and flow tests.
  - `TypeScript` (`tsc -b`, `tsc --noEmit`) for strict typechecking across all workspaces.
  - `esbuild` for production backend bundling.

---

## Local Setup & Quickstart

### 1. Prerequisites
- **Node.js**: `^20.19.0` or `>=22.12.0` (developed and tested with Node 24)
- **npm**: `v10+` or `v11+`
- **PostgreSQL**: Running locally on port `5432` with permission to create extensions (`btree_gist`) and databases.

### 2. Install Dependencies
Run from the repository root:

```powershell
npm install
```

### 3. Configure Environment Variables
Copy the example environment file for the API:

```powershell
Copy-Item apps\api\.env.example apps\api\.env
```

Verify or configure the following keys in `apps/api/.env`:

```env
NODE_ENV=development
PORT=4000
DATABASE_URL="postgresql://bowlbox:password@localhost:5432/bowlbox?schema=public"
DEMO_VENUE_ID="bowlbox-demo"
TRUSTED_WEB_ORIGIN="http://localhost:5173"
STAFF_SESSION_TTL_MINUTES=720
WALK_IN_PAYMENT_TOKEN_SECRET=replace-with-at-least-32-random-characters
STAFF_BOOTSTRAP_EMAIL=manager@bowlbox.local
STAFF_BOOTSTRAP_PASSWORD=SuperSecretPassword123
STAFF_BOOTSTRAP_NAME="Venue Manager"
```

> **Note**: For local development, `apps/web` defaults to proxying `/api` requests to `http://localhost:4000` via Vite, so no frontend `.env` file is required unless hosting on separate origins.

### 4. Database Migration & Seed
Apply all 9 Prisma migrations and seed the initial venue configuration, lanes 1–4, shoe inventory, and bootstrap manager account:

```powershell
npm run db:migrate
npm run db:seed
```

### 5. Start Development Servers
Start the backend API and frontend dev server:

**Terminal 1 (Backend API):**
```powershell
npm run dev:api
```
*API starts on `http://localhost:4000`.*

**Terminal 2 (Frontend Web App):**
```powershell
npm run dev
```
*Web app starts on `http://localhost:5173` (or `http://localhost:5174`).*

Open your browser to:
- **Customer Homepage**: `http://localhost:5173/`
- **Customer Booking Flow**: `http://localhost:5173/book`
- **Staff Back-Office Console**: `http://localhost:5173/staff/login`

---

## Verification Suite

All tests can be executed from the repository root:

| Test Target | Command | Verification Scope | Status |
| :--- | :--- | :--- | :--- |
| **Typecheck** | `npm run typecheck` | Strict TypeScript check across `@bowlbox/shared`, `@bowlbox/web`, and `@bowlbox/api`. | **0 errors** |
| **Shared Contracts** | `npm run test:shared` | Booking grid, timezone conversions, price math, Zod schemas, role permissions. | **26 passed** |
| **Web UI & Flows** | `npm run test:web` | Vitest suites: customer booking, walk-in payments, staff shell, dashboard, lanes, bookings roster, reports, audit log, 3D math & camera smoothness. | **70 passed (11 suites)** |
| **API Integration** | `npm run test:api` | Live PostgreSQL integration tests (`bowlbox_test`): holds, exclusion constraints, checkout races, staff auth, lane blocks, walk-in cash, audit triggers. | **121 passed (10 suites)** |
| **Full Build** | `npm run build` | Vite client build (`apps/web/dist`) and esbuild server bundle (`apps/api/dist/server.js`). | **0 errors** |

**Total Automated Tests**: **217 passed, 0 failed**.

---

## Concurrency & Data Integrity Invariants

1. **GiST Exclusion Constraint (`bookings_lane_no_overlap`)**:
   PostgreSQL enforces that no two non-terminal bookings (`held`, `pending_payment`, `confirmed`, `checked_in`, `in_progress`) on the same lane can overlap over their half-open interval `[startAt, blockEndAt)`. Even under concurrent API requests, overlaps are rejected by the database.
2. **Row-Level Lane Locking (`SELECT ... FOR UPDATE`)**:
   Booking hold creation, walk-in creation, and lane maintenance blocks lock the target lane row inside a transaction to prevent race conditions before writing bookings.
3. **Immutable Price Snapshots**:
   Pricing (lane rate, shoe pairs, unit price, subtotal, and total) is snapshot atomically at hold creation. Subsequent venue price changes never alter existing booking obligations.
4. **Append-Only Audit Trigger**:
   PostgreSQL database triggers intercept any `UPDATE`, `DELETE`, or `TRUNCATE` operations on the `audit_events` table and raise an exception, guaranteeing compliance history preservation.
5. **Session & Security Invariants**:
   Staff sessions use opaque 256-bit random tokens, stored only as SHA-256 hashes. State-changing requests enforce `Origin` header validation against `TRUSTED_WEB_ORIGIN`. Deactivating a staff account automatically revokes all active sessions. The last active venue manager cannot be demoted or deactivated.

---

## Scope Boundaries & Portfolio Limitations

BowlBox is designed as a local portfolio showcase and code demonstration. The following features are intentionally simulated or scoped:

1. **Simulated Payment Gateway**:
   Online checkout interacts with an internal mock payment provider simulating payment transitions (`succeed`, `fail`, `cancel`). It does not integrate with Stripe, Adyen, or PayPal.
2. **Simulated Physical Hardware**:
   Turnstiles, POS receipt printers, physical cash drawers, and bowling lane pinsetter sensors are not integrated with hardware drivers. Cash payments are recorded manually by staff via the Cash Desk interface.
3. **Single Venue Architecture**:
   The database and application are pre-configured for a single flagship venue (`bowlbox-demo` in Karachi, Pakistan, `Asia/Karachi` timezone).
4. **Single-Process Hold Expiry**:
   Hold expiration runs an in-process timer worker inside the API server alongside lazy expiration on read requests. In multi-server production environments, this would use a distributed scheduler or Redis/BullMQ.
5. **No Public Customer Authentication**:
   Customers book as guests with verified contact details; customer self-service account portals or password-based profiles are omitted in favor of staff-managed rosters.

---

## Available Scripts

From the repository root:

- `npm run dev` — Start Vite frontend dev server.
- `npm run dev:api` — Start Express API with auto-reload (`tsx watch`).
- `npm run build` — Build both web and API for production.
- `npm run typecheck` — Run TypeScript compiler checks across all workspaces.
- `npm run test` — Run all test suites (shared, web, api).
- `npm run test:shared` — Run shared contract and booking grid tests.
- `npm run test:web` — Run web component and flow tests with Vitest.
- `npm run test:api` — Run backend integration tests against PostgreSQL.
- `npm run preview` — Preview the production web build locally.
- `npm run db:migrate` — Run Prisma development migrations.
- `npm run db:deploy` — Apply pending migrations in deployment environments.
- `npm run db:seed` — Seed demo venue data and bootstrap manager account.
- `npm run db:studio` — Open Prisma Studio web interface for database inspection.

---

## 🎥 Application Demo

Watch BowlBox in action — from the customer booking
experience to staff lane management.

[▶ Watch the BowlBox Demo](https://youtu.be/Vf70VpDuWdA)