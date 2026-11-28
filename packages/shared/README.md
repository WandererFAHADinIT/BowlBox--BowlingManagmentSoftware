# BowlBox Shared

`@bowlbox/shared` is the single source of truth for data contracts, validation
schemas, demo venue configuration, and booking-time utilities used by the
BowlBox frontend and backend.

The package is exported as TypeScript source. There is no separate build step:
Vite and TypeScript resolve it directly through the workspace link.

## What is inside

```text
packages/shared/src/
  contracts/
    common.ts       Currency codes, ISO date/time strings, money in minor units
    venue.ts        Lane, shoe size, venue pricing, and venue settings contracts
    customer.ts     Guest customer and optional shoe selection contracts
    pricing.ts      Price line items and price breakdown contracts
    payment.ts      Payment status, payment details, and simulated outcome contracts
    booking.ts      Availability, hold, checkout, walk-in, and status contracts
    staff.ts        Staff roles, permissions, users, sessions, and audit contracts
    errors.ts       Standard API error response contract
  venue/
    demoVenue.ts    Centralized, validated demo venue configuration
  booking/
    grid.ts         Daily booking start-time generation
  time.ts           Timezone-aware date/time helpers
  index.ts          Public package exports
```

TypeScript types are inferred from the Zod schemas, so each contract has exactly
one definition and the runtime validation can never drift from the type.

## Importing types and schemas

Import everything from the package root:

```ts
import {
  bookingHoldRequestSchema,
  demoVenue,
  generateBookingStartTimes,
} from '@bowlbox/shared'
import type { BookingHoldRequest, VenueSettings } from '@bowlbox/shared'
```

Validate untrusted input with the schemas:

```ts
const result = bookingHoldRequestSchema.safeParse(payload)

if (!result.success) {
  // result.error contains structured validation issues
}
```

## Venue configuration

The demo venue lives in `src/venue/demoVenue.ts`. It contains the lane list,
timezone, opening and closing times, play and cleanup durations, booking
interval, booking window, hold duration, bowlers-per-lane limit, currency,
prices, and shoe inventory.

```ts
import { demoVenue } from '@bowlbox/shared'

console.log(demoVenue.timezone) // 'Asia/Karachi'
console.log(demoVenue.lanes.length) // 4
```

The configuration is parsed through `venueSettingsSchema` at import time, so an
invalid configuration fails immediately instead of causing subtle UI bugs.

All prices are stored in minor currency units. For example, PKR 2,500.00 is
stored as `250_000` paisa.

## Booking grid

`generateBookingStartTimes(calendarDate, venue)` in `src/booking/grid.ts`
returns every valid start time for a day:

```ts
import { demoVenue, generateBookingStartTimes } from '@bowlbox/shared'

const starts = generateBookingStartTimes('2026-11-10', demoVenue)

starts[0].startTime // '2026-11-10T10:00:00+05:00'
starts.at(-1)?.startTime // '2026-11-10T23:25:00+05:00'
starts.at(-1)?.cleanupEndTime // '2026-11-11T00:00:00+05:00'
```

The grid starts at the venue opening time, advances by the booking interval
(35 minutes for the demo venue), and stops at the latest start whose play and
cleanup still fit before closing. Timezone conversion uses the IANA timezone
from the venue configuration through `Intl.DateTimeFormat`, not hard-coded
offsets.

The calculation has no React dependency, so the backend can reuse it.

## Booking contracts

`booking.ts` defines the full booking status lifecycle, the subset that occupies
a lane, the walk-in payment-eligible subset, the hold request/response contracts,
`BookingDetails` for lookup, and the staff walk-in request/response contracts.
Walk-in requests are a discriminated union on `mode`: `scheduled` requires `date`
and `startTime`, while `immediate` omits them. Walk-in customer email and phone
are optional. Staff walk-in responses include a nullable `payment` and an
`onlinePaymentToken`, and the cash list/collection response contracts are shared
by the API and web client. `WalkInOnlinePayment` is the customer-safe payment
contract: it includes the booking details needed for payment but only the
customer's first and last name. The shared statuses are:

```text
held, pending_payment, confirmed, checked_in, in_progress,
completed, cancelled, expired, no_show
```

Only `held`, `pending_payment`, `confirmed`, `checked_in`, and `in_progress`
occupy a lane. Walk-in cash and online payment are allowed for `confirmed`,
`checked_in`, `in_progress`, and `completed` bookings. The frontend and API must
use these shared constants rather than maintaining separate status lists.
`StaffWalkInBooking.paymentState` distinguishes `unpaid`, `pending`, and `paid`;
the API exposes it so the frontend does not infer payment state from a missing
successful payment.

## Payment contracts

`payment.ts` defines the payment lifecycle:

```text
pending, succeeded, failed, cancelled, refunded
```

It also defines `PaymentDetails`, including the provider name (`simulated` or
`cash`), the `simulate_payment` next action, and the supported simulated
completion outcomes: `succeed`, `fail`, and `cancel`. `booking.ts` exports
`CheckoutResponse`, `PaymentCompletionResponse`, and `CashPaymentResponse` for
the API's checkout, simulated completion, and walk-in cash settlement endpoints.
The same checkout and completion contracts are reused by the token-based walk-in
online payment routes; the token itself is opaque to the web client.

Payment amounts and currencies are validated with the same shared schemas as
booking prices and remain integer minor units. Cash and walk-in online settlement
use the booking's immutable price snapshot and never trust a client-supplied
amount.

## Staff contracts

`staff.ts` defines the `manager`, `receptionist`, and `staff` roles, their
permission sets, staff user/session response schemas, staff creation and update
requests, and audit event schemas. `roleHasPermission` and `permissionsForRole`
are shared by the API and web app so both surfaces use the same access rules.

## Scripts

Run shared checks from the repository root:

```powershell
npm run typecheck
npm run test:shared
```

Or from `packages/shared`:

```powershell
npm run typecheck
npm run test
```

Tests use the Node.js built-in test runner and require Node.js 22.18+ (or Node
24), which can execute TypeScript directly.
