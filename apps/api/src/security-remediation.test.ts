import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  checkoutResponseSchema,
  demoVenue,
  generateBookingStartTimes,
  staffSessionResponseSchema,
  staffWalkInBookingSchema,
  walkInOnlinePaymentSchema,
  type ApiErrorResponse,
  type CheckoutResponse,
  type CreateWalkInBookingRequest,
  type SimulatedPaymentOutcome,
  type StaffSessionResponse,
  type StaffWalkInBooking,
  type WalkInOnlinePayment,
} from '@bowlbox/shared'

import { createApp } from './app.js'
import { hashPassword } from './auth/password.js'
import {
  DEFAULT_WALK_IN_PAYMENT_TOKEN_SECRET,
  parseWalkInPaymentTokenSecret,
} from './config/env.js'
import { prisma } from './db/prisma.js'
import { resetWalkInPaymentRateLimits } from './payments/rate-limit.js'
import { walkInPaymentTokenExpiry } from './payments/walk-in-payment-token.js'
import {
  addCalendarDays,
  getVenueToday,
} from './services/booking-schedule.js'

interface ApiResult {
  status: number
  body: unknown
  headers: Headers
}

interface ApiOptions {
  origin?: string | null
}

let server: Server
let baseUrl = ''
let managerCookie = ''
let managerId = ''
let staffCookie = ''
let staffId = ''
const password = 'correct horse battery'
const managerEmail = `sec-manager-${randomUUID()}@example.com`
const staffEmail = `sec-staff-${randomUUID()}@example.com`
const testDate = addCalendarDays(getVenueToday(demoVenue), 1)
const startTimes = generateBookingStartTimes(testDate, demoVenue)
const targetStartTime = startTimes[0]?.startTime ?? ''

function jsonBody(body: unknown): Pick<RequestInit, 'body' | 'headers'> {
  return {
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  }
}

async function api(
  path: string,
  init: RequestInit = {},
  cookie = managerCookie,
  options: ApiOptions = {},
): Promise<ApiResult> {
  const headers = new Headers(init.headers)
  const method = (init.method ?? 'GET').toUpperCase()

  if (cookie) {
    headers.set('cookie', cookie)
  }

  if (
    options.origin !== null &&
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    !headers.has('origin')
  ) {
    headers.set('origin', options.origin ?? 'http://localhost:5173')
  }

  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
  })
  const text = await response.text()

  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    headers: response.headers,
  }
}

function errorCode(result: ApiResult): string {
  return (result.body as ApiErrorResponse).error.code
}

function sessionCookie(result: ApiResult): string {
  const setCookie = result.headers.get('set-cookie')
  assert.ok(setCookie, 'Login must set a session cookie.')
  return setCookie.split(';')[0] ?? ''
}

async function login(email: string): Promise<string> {
  const result = await api(
    '/api/staff/auth/login',
    {
      method: 'POST',
      ...jsonBody({
        email,
        password,
      }),
    },
    '',
  )

  assert.equal(result.status, 200)
  const session = staffSessionResponseSchema.parse(
    result.body,
  ) as StaffSessionResponse
  assert.equal(session.user.email, email)
  return sessionCookie(result)
}

async function postWalkIn(
  body: CreateWalkInBookingRequest,
  cookie = managerCookie,
): Promise<ApiResult> {
  return api(
    '/api/staff/bookings/walk-ins',
    {
      method: 'POST',
      ...jsonBody(body),
    },
    cookie,
  )
}

async function postCashPayment(
  bookingId: string,
  cookie = managerCookie,
): Promise<ApiResult> {
  return api(
    `/api/staff/bookings/walk-ins/${bookingId}/cash-payments`,
    {
      method: 'POST',
    },
    cookie,
  )
}

async function postCancelPendingPayment(
  bookingId: string,
  cookie = managerCookie,
  options: ApiOptions = {},
): Promise<ApiResult> {
  return api(
    `/api/staff/bookings/walk-ins/${bookingId}/cancel-pending-payment`,
    {
      method: 'POST',
    },
    cookie,
    options,
  )
}

async function getWalkInPayment(token: string): Promise<ApiResult> {
  return api(`/api/walk-in-payments/${encodeURIComponent(token)}`, {}, '')
}

async function postWalkInCheckout(token: string): Promise<ApiResult> {
  return api(
    `/api/walk-in-payments/${encodeURIComponent(token)}/checkout`,
    {
      method: 'POST',
    },
    '',
  )
}

async function postWalkInSimulate(
  token: string,
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
): Promise<ApiResult> {
  return api(
    `/api/walk-in-payments/${encodeURIComponent(token)}/payments/${paymentId}/simulate`,
    {
      method: 'POST',
      ...jsonBody({ outcome }),
    },
    '',
  )
}

function parseWalkIn(result: ApiResult): StaffWalkInBooking {
  assert.equal(result.status, 201)
  return staffWalkInBookingSchema.parse(result.body)
}

function parseWalkInPayment(result: ApiResult): WalkInOnlinePayment {
  assert.equal(result.status, 200)
  return walkInOnlinePaymentSchema.parse(result.body)
}

function parseWalkInCheckout(result: ApiResult): CheckoutResponse {
  assert.equal(result.status, 201)
  return checkoutResponseSchema.parse(result.body)
}

function sampleScheduledWalkIn(
  laneId: string,
  startTime: string,
  extra: Partial<CreateWalkInBookingRequest> = {},
): CreateWalkInBookingRequest {
  return {
    mode: 'scheduled',
    laneId,
    date: testDate,
    startTime,
    customer: {
      firstName: 'Alice',
      lastName: 'SecurityTester',
      email: 'alice.tester@example.com',
      phone: '+15555550199',
    },
    partySize: 2,
    shoeSelections: [
      {
        size: demoVenue.shoeSizes[0]?.size ?? 'M9',
        quantity: 2,
      },
    ],
    staffNote: 'VIP security test guest',
    ...extra,
  }
}

async function resetAuditEvents(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "audit_events" DISABLE TRIGGER "audit_events_prevent_truncate"',
  )
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "audit_events" DISABLE TRIGGER "audit_events_append_only"',
  )

  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "audit_events"')
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "audit_events" ENABLE TRIGGER "audit_events_append_only"',
    )
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "audit_events" ENABLE TRIGGER "audit_events_prevent_truncate"',
    )
  }
}

async function resetTestData(): Promise<void> {
  resetWalkInPaymentRateLimits()
  await resetAuditEvents()
  await prisma.laneBlock.deleteMany({
    where: {
      venueId: demoVenue.id,
    },
  })
  await prisma.booking.deleteMany({
    where: {
      venueId: demoVenue.id,
    },
  })
  await prisma.lane.updateMany({
    where: {
      venueId: demoVenue.id,
    },
    data: {
      status: 'active',
    },
  })
  await Promise.all(
    demoVenue.shoeSizes.map((shoe) =>
      prisma.shoeInventory.update({
        where: {
          venueId_size: {
            venueId: demoVenue.id,
            size: shoe.size,
          },
        },
        data: {
          totalQuantity: shoe.inStock,
          reservedQuantity: 0,
          checkedOutQuantity: 0,
          damagedQuantity: 0,
        },
      }),
    ),
  )
}

describe('Phase 2E Security Remediation', { concurrency: false }, () => {
  before(async () => {
    const manager = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: managerEmail,
        displayName: 'Security Manager',
        passwordHash: await hashPassword(password),
        role: 'manager',
      },
    })
    managerId = manager.id

    const staff = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: staffEmail,
        displayName: 'Security Staff',
        passwordHash: await hashPassword(password),
        role: 'staff',
      },
    })
    staffId = staff.id

    await new Promise<void>((resolve) => {
      server = createApp().listen(0, '127.0.0.1', () => {
        resolve()
      })
    })

    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    baseUrl = `http://127.0.0.1:${address.port}`
    managerCookie = await login(manager.email)
    staffCookie = await login(staff.email)
  })

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error)
          return
        }
        resolve()
      })
    })

    await resetTestData()
    await prisma.staffUser.deleteMany({
      where: {
        id: {
          in: [managerId, staffId],
        },
      },
    })
    await prisma.$disconnect()
  })

  beforeEach(async () => {
    await resetTestData()
  })

  test('Public PII: prevents public endpoints from exposing walk-in booking PII or payment records', async () => {
    const lane = demoVenue.lanes[0]
    assert.ok(lane)
    const booking = parseWalkIn(
      await postWalkIn(sampleScheduledWalkIn(lane.id, targetStartTime)),
    )

    // Unauthenticated GET /api/bookings/:id must return 404 booking_not_found
    const publicBookingLookup = await api(
      `/api/bookings/${booking.bookingId}`,
      {},
      '',
    )
    assert.equal(publicBookingLookup.status, 404)
    assert.equal(errorCode(publicBookingLookup), 'booking_not_found')

    // Authenticated staff GET /api/bookings/:id succeeds
    const staffBookingLookup = await api(
      `/api/bookings/${booking.bookingId}`,
      {},
      managerCookie,
    )
    assert.equal(staffBookingLookup.status, 200)

    // Customer walk-in payment link contract has PII omitted
    const tokenPayment = parseWalkInPayment(
      await getWalkInPayment(booking.onlinePaymentToken),
    )
    assert.equal(tokenPayment.customer.firstName, 'Alice')
    assert.equal(tokenPayment.customer.lastName, 'SecurityTester')
    assert.equal('bookingId' in tokenPayment, false)
    // Email, phone, staffNote must not be exposed in walkInOnlinePaymentSchema
    assert.equal((tokenPayment as any).customer.email, undefined)
    assert.equal((tokenPayment as any).customer.phone, undefined)
    assert.equal((tokenPayment as any).staffNote, undefined)

    // Initiate payment to create a payment record
    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    assert.equal('bookingId' in checkout, false)
    const paymentId = checkout.payment.paymentId

    // Unauthenticated GET /api/payments/:id must return 404 payment_not_found
    const publicPaymentLookup = await api(
      `/api/payments/${paymentId}`,
      {},
      '',
    )
    assert.equal(publicPaymentLookup.status, 404)
    assert.equal(errorCode(publicPaymentLookup), 'payment_not_found')

    // Authenticated staff GET /api/payments/:id succeeds
    const staffPaymentLookup = await api(
      `/api/payments/${paymentId}`,
      {},
      managerCookie,
    )
    assert.equal(staffPaymentLookup.status, 200)
  })

  test('Rate limiting: walk-in payment token endpoints enforce rate limits and respond with 429 and Retry-After', async () => {
    const lane = demoVenue.lanes[0]
    assert.ok(lane)
    const booking = parseWalkIn(
      await postWalkIn(sampleScheduledWalkIn(lane.id, targetStartTime)),
    )

    // Token limit is 20 requests per minute
    for (let i = 0; i < 20; i++) {
      const res = await getWalkInPayment(booking.onlinePaymentToken)
      assert.equal(res.status, 200, `Request ${i + 1} should succeed`)
    }

    // 21st request should be rate-limited
    const rateLimited = await getWalkInPayment(booking.onlinePaymentToken)
    assert.equal(rateLimited.status, 429)
    assert.equal(errorCode(rateLimited), 'too_many_requests')
    const retryAfter = rateLimited.headers.get('retry-after')
    assert.ok(retryAfter, 'Must set Retry-After header')
    assert.ok(Number(retryAfter) > 0)

    // Resetting rate limits allows immediate access again
    resetWalkInPaymentRateLimits()
    const allowedAfterReset = await getWalkInPayment(booking.onlinePaymentToken)
    assert.equal(allowedAfterReset.status, 200)
  })

  test('Security headers: walk-in endpoints include anti-caching and security headers', async () => {
    const lane = demoVenue.lanes[0]
    assert.ok(lane)
    const booking = parseWalkIn(
      await postWalkIn(sampleScheduledWalkIn(lane.id, targetStartTime)),
    )

    const result = await getWalkInPayment(booking.onlinePaymentToken)
    assert.equal(result.status, 200)

    // Anti-cache headers
    assert.equal(
      result.headers.get('cache-control'),
      'no-store, no-cache, must-revalidate, private',
    )
    assert.equal(result.headers.get('pragma'), 'no-cache')
    assert.equal(result.headers.get('referrer-policy'), 'no-referrer')

    // Express security headers
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(result.headers.get('x-frame-options'), 'DENY')
  })

  test('Staff pending payment cancellation: unblocks walk-in for cash collection and writes audit event', async () => {
    const lane = demoVenue.lanes[0]
    assert.ok(lane)
    const booking = parseWalkIn(
      await postWalkIn(sampleScheduledWalkIn(lane.id, targetStartTime)),
    )

    // Initiate checkout: status becomes pending
    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    assert.equal(checkout.payment.status, 'pending')

    // Cash collection while pending fails with 409 cash_payment_pending
    const cashWhilePending = await postCashPayment(booking.bookingId)
    assert.equal(cashWhilePending.status, 409)
    assert.equal(errorCode(cashWhilePending), 'cash_payment_pending')

    // Cancel pending payment requires authentication
    const unauthCancel = await postCancelPendingPayment(booking.bookingId, '')
    assert.equal(unauthCancel.status, 401)

    // Cancel pending payment requires payments.cash permission (staff role lacks it)
    const staffCancel = await postCancelPendingPayment(
      booking.bookingId,
      staffCookie,
    )
    assert.equal(staffCancel.status, 403)
    assert.equal(errorCode(staffCancel), 'forbidden')

    // Cancel pending payment requires trusted origin
    const untrustedCancel = await postCancelPendingPayment(
      booking.bookingId,
      managerCookie,
      { origin: 'https://attacker.com' },
    )
    assert.equal(untrustedCancel.status, 403)
    assert.equal(errorCode(untrustedCancel), 'untrusted_origin')

    // Successful staff cancellation
    const cancelRes = await postCancelPendingPayment(booking.bookingId)
    assert.equal(cancelRes.status, 200)
    assert.equal((cancelRes.body as any).payment.status, 'cancelled')
    assert.equal(
      (cancelRes.body as any).payment.failureReason,
      'staff_cancelled',
    )

    // Verify audit event
    const auditEvents = await prisma.auditEvent.findMany({
      where: {
        venueId: demoVenue.id,
        action: 'payment.staff_cancelled',
      },
    })
    assert.equal(auditEvents.length, 1)
    assert.equal(auditEvents[0]?.actorStaffId, managerId)
    assert.equal(auditEvents[0]?.actorRole, 'manager')
    assert.equal((auditEvents[0]?.details as any).bookingId, booking.bookingId)

    // Idempotent retry: cancelling again returns the same cancelled payment
    const cancelRetry = await postCancelPendingPayment(booking.bookingId)
    assert.equal(cancelRetry.status, 200)
    assert.equal((cancelRetry.body as any).payment.status, 'cancelled')

    // Cash collection now succeeds immediately!
    const cashRes = await postCashPayment(booking.bookingId)
    assert.equal(cashRes.status, 201)
    assert.equal((cashRes.body as any).payment.status, 'succeeded')
    assert.equal((cashRes.body as any).payment.provider, 'cash')
  })

  test('Staff pending payment cancellation: rejects cancellation when no pending payment exists or booking already paid', async () => {
    const lane = demoVenue.lanes[0]
    assert.ok(lane)
    const booking = parseWalkIn(
      await postWalkIn(sampleScheduledWalkIn(lane.id, targetStartTime)),
    )

    // No payment initiated yet
    const cancelWithoutPending = await postCancelPendingPayment(
      booking.bookingId,
    )
    assert.equal(cancelWithoutPending.status, 409)
    assert.equal(errorCode(cancelWithoutPending), 'no_pending_payment')

    // Now collect cash first
    const cashRes = await postCashPayment(booking.bookingId)
    assert.equal(cashRes.status, 201)

    // Cancelling an already-paid booking fails with booking_already_paid
    const cancelPaid = await postCancelPendingPayment(booking.bookingId)
    assert.equal(cancelPaid.status, 409)
    assert.equal(errorCode(cancelPaid), 'booking_already_paid')
  })

  test('Concurrency: race between staff cancellation and customer online completion serializes safely', async () => {
    const lane = demoVenue.lanes[0]
    assert.ok(lane)
    const booking = parseWalkIn(
      await postWalkIn(sampleScheduledWalkIn(lane.id, targetStartTime)),
    )

    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    const paymentId = checkout.payment.paymentId

    // Concurrent race: customer completes simulated payment while staff cancels
    const [cancelResult, simulateResult] = await Promise.all([
      postCancelPendingPayment(booking.bookingId),
      postWalkInSimulate(booking.onlinePaymentToken, paymentId, 'succeed'),
    ])

    // Exactly one operation wins, the other fails with 409
    const statuses = [cancelResult.status, simulateResult.status].sort()
    assert.deepEqual(
      statuses,
      [200, 409],
      'One must succeed (200) and the other must be rejected (409)',
    )

    if (cancelResult.status === 200) {
      assert.equal(simulateResult.status, 409)
      assert.equal(errorCode(simulateResult), 'payment_already_final')
    } else {
      assert.equal(simulateResult.status, 200)
      assert.equal(cancelResult.status, 409)
      assert.equal(errorCode(cancelResult), 'booking_already_paid')
    }

    // Single payment record in database
    const payments = await prisma.payment.findMany({
      where: { bookingId: booking.bookingId },
    })
    assert.equal(payments.length, 1)
  })

  test('Token secret hardening: fails closed outside development and test environments', () => {
    // In production, missing secret must throw
    assert.throws(
      () => parseWalkInPaymentTokenSecret(undefined, 'production'),
      /WALK_IN_PAYMENT_TOKEN_SECRET is required outside development and test environments/,
    )

    // In production, default fallback secret must throw
    assert.throws(
      () =>
        parseWalkInPaymentTokenSecret(
          DEFAULT_WALK_IN_PAYMENT_TOKEN_SECRET,
          'production',
        ),
      /WALK_IN_PAYMENT_TOKEN_SECRET cannot use the default development secret/,
    )

    // In production, secret shorter than 32 chars must throw
    assert.throws(
      () =>
        parseWalkInPaymentTokenSecret('short-secret-123', 'production'),
      /at least 32 characters/,
    )

    // Valid 32+ character secret succeeds in production
    const validSecret = 'a'.repeat(32)
    assert.equal(
      parseWalkInPaymentTokenSecret(validSecret, 'production'),
      validSecret,
    )

    // Development allows fallback
    assert.equal(
      parseWalkInPaymentTokenSecret(undefined, 'development'),
      DEFAULT_WALK_IN_PAYMENT_TOKEN_SECRET,
    )
  })

  test('Token lifetime: capped at 24 hours from creation', () => {
    const now = new Date()
    // Far-future booking cleanup end: 30 days ahead
    const farFutureBlockEnd = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000)

    const expiry = walkInPaymentTokenExpiry(farFutureBlockEnd, now)
    const maxAllowed = now.getTime() + 24 * 60 * 60 * 1000

    assert.equal(
      expiry.getTime(),
      maxAllowed,
      'Token expiry must be capped at 24 hours even for bookings far in the future',
    )
  })

  test('Audit log IP capture: client IP is recorded in payment audit events', async () => {
    const lane = demoVenue.lanes[0]
    assert.ok(lane)
    const booking = parseWalkIn(
      await postWalkIn(sampleScheduledWalkIn(lane.id, targetStartTime)),
    )

    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    const paymentId = checkout.payment.paymentId

    await postWalkInSimulate(booking.onlinePaymentToken, paymentId, 'succeed')

    const initiatedAudit = await prisma.auditEvent.findFirst({
      where: {
        venueId: demoVenue.id,
        action: 'payment.walk_in_online_initiated',
        entityId: paymentId,
      },
    })
    assert.ok(initiatedAudit)
    assert.ok(initiatedAudit.ipAddress, 'Initiated audit must have an ipAddress')

    const succeededAudit = await prisma.auditEvent.findFirst({
      where: {
        venueId: demoVenue.id,
        action: 'payment.walk_in_online_succeeded',
        entityId: paymentId,
      },
    })
    assert.ok(succeededAudit)
    assert.ok(succeededAudit.ipAddress, 'Succeeded audit must have an ipAddress')
  })
})
