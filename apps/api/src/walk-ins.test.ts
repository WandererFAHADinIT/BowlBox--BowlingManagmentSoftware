import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  availabilityResponseSchema,
  cashPaymentResponseSchema,
  checkoutResponseSchema,
  demoVenue,
  generateBookingStartTimes,
  parseTimeToMinutes,
  paymentCompletionResponseSchema,
  staffSessionResponseSchema,
  staffWalkInBookingListResponseSchema,
  staffWalkInBookingSchema,
  walkInOnlinePaymentSchema,
  zonedDateTimeToUtc,
  type ApiErrorResponse,
  type AvailabilityResponse,
  type CashPaymentResponse,
  type CheckoutResponse,
  type CreateWalkInBookingRequest,
  type PaymentCompletionResponse,
  type SimulatedPaymentOutcome,
  type StaffSessionResponse,
  type StaffWalkInBooking,
  type StaffWalkInBookingListResponse,
  type WalkInOnlinePayment,
} from '@bowlbox/shared'

import { createApp } from './app.js'
import { hashPassword } from './auth/password.js'
import type { AuthenticatedStaff } from './auth/types.js'
import { prisma } from './db/prisma.js'
import type { CashPaymentProvider } from './payments/payment-provider.js'
import { createWalkInPaymentToken } from './payments/walk-in-payment-token.js'
import {
  addCalendarDays,
  findImmediateBookingStart,
  getVenueToday,
} from './services/booking-schedule.js'
import {
  CashPaymentError,
  collectCashPayment,
} from './services/cash-payments.js'

interface ApiResult {
  status: number
  body: unknown
  headers: Headers
}

interface ApiOptions {
  origin?: string | null
}

type ScheduledWalkIn = Extract<
  CreateWalkInBookingRequest,
  { mode: 'scheduled' }
>
type ImmediateWalkIn = Extract<
  CreateWalkInBookingRequest,
  { mode: 'immediate' }
>

let server: Server
let baseUrl = ''
let managerCookie = ''
let managerId = ''
let staffCookie = ''
let staffId = ''
const password = 'correct horse battery'
const managerEmail = `walk-in-manager-${randomUUID()}@example.com`
const staffEmail = `walk-in-staff-${randomUUID()}@example.com`
const testDate = addCalendarDays(getVenueToday(demoVenue), 1)
const startTimes = generateBookingStartTimes(testDate, demoVenue)
const firstStart = startTimes[0]
const secondStart = startTimes[1]
const thirdStart = startTimes[2]
const fourthStart = startTimes[3]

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

async function getCashWalkIns(
  cookie = managerCookie,
): Promise<ApiResult> {
  return api('/api/staff/bookings/walk-ins', {}, cookie)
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

async function getWalkInPayment(token: string): Promise<ApiResult> {
  return api(
    `/api/walk-in-payments/${encodeURIComponent(token)}`,
    {},
    '',
  )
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

async function postPublicSimulate(
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
): Promise<ApiResult> {
  return api(
    `/api/payments/${paymentId}/simulate`,
    {
      method: 'POST',
      ...jsonBody({ outcome }),
    },
    '',
  )
}

async function postBookingCheckout(bookingId: string): Promise<ApiResult> {
  return api(
    `/api/bookings/${bookingId}/checkout`,
    {
      method: 'POST',
    },
    '',
  )
}

function parseCashPayment(result: ApiResult): CashPaymentResponse {
  assert.equal(result.status, 201)
  return cashPaymentResponseSchema.parse(result.body)
}

function parseWalkInPayment(result: ApiResult): WalkInOnlinePayment {
  assert.equal(result.status, 200)
  return walkInOnlinePaymentSchema.parse(result.body)
}

function parseWalkInCheckout(result: ApiResult): CheckoutResponse {
  assert.equal(result.status, 201)
  return checkoutResponseSchema.parse(result.body)
}

function parseWalkInCompletion(
  result: ApiResult,
): PaymentCompletionResponse {
  assert.equal(result.status, 200)
  return paymentCompletionResponseSchema.parse(result.body)
}

function parseCashWalkIns(
  result: ApiResult,
): StaffWalkInBookingListResponse {
  assert.equal(result.status, 200)
  return staffWalkInBookingListResponseSchema.parse(result.body)
}

async function getAvailability(date: string): Promise<AvailabilityResponse> {
  const result = await api(
    `/api/availability?date=${encodeURIComponent(date)}`,
    {},
    '',
  )

  assert.equal(result.status, 200)
  return availabilityResponseSchema.parse(result.body)
}

function makeScheduled(
  overrides: Partial<ScheduledWalkIn> = {},
): ScheduledWalkIn {
  return {
    mode: 'scheduled',
    laneId: demoVenue.lanes[0].id,
    date: testDate,
    startTime: firstStart.startTime,
    partySize: 2,
    customer: {
      firstName: 'Walk',
      lastName: 'In',
    },
    shoeSelections: [{ size: '8', quantity: 2 }],
    ...overrides,
  }
}

function makeImmediate(
  overrides: Partial<ImmediateWalkIn> = {},
): ImmediateWalkIn {
  return {
    mode: 'immediate',
    laneId: demoVenue.lanes[2].id,
    partySize: 2,
    customer: {
      firstName: 'Now',
      lastName: 'Bowler',
    },
    shoeSelections: [],
    ...overrides,
  }
}

function parseWalkIn(result: ApiResult): StaffWalkInBooking {
  assert.equal(result.status, 201)
  return staffWalkInBookingSchema.parse(result.body)
}

function managerActor(): AuthenticatedStaff {
  return {
    sessionId: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000),
    user: {
      id: managerId,
      venueId: demoVenue.id,
      email: managerEmail,
      displayName: 'Walk-in Manager',
      role: 'manager',
      active: true,
    },
    permissions: ['payments.cash'],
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

async function resetWalkInData(): Promise<void> {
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

describe('staff walk-in bookings', { concurrency: false }, () => {
  before(async () => {
    const manager = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: managerEmail,
        displayName: 'Walk-in Manager',
        passwordHash: await hashPassword(password),
        role: 'manager',
      },
    })
    managerId = manager.id

    const staff = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: staffEmail,
        displayName: 'Walk-in Staff',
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

    await resetWalkInData()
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
    await resetWalkInData()
  })

  test('requires authentication and the bookings.manage permission', async () => {
    const unauthenticated = await postWalkIn(makeScheduled(), '')
    assert.equal(unauthenticated.status, 401)
    assert.equal(errorCode(unauthenticated), 'authentication_required')

    const forbidden = await postWalkIn(makeScheduled(), staffCookie)
    assert.equal(forbidden.status, 403)
    assert.equal(errorCode(forbidden), 'forbidden')
  })

  test('creates a confirmed scheduled walk-in without a payment record', async () => {
    const result = await postWalkIn(
      makeScheduled({
        customer: {
          firstName: 'Scheduled',
          lastName: 'Guest',
          phone: '+92 300 5550000',
        },
        shoeSelections: [{ size: '9', quantity: 2 }],
        staffNote: 'Birthday group',
      }),
    )
    const booking = parseWalkIn(result)

    assert.equal(booking.status, 'confirmed')
    assert.equal(booking.source, 'walk_in')
    assert.equal(booking.startMode, 'scheduled')
    assert.equal(booking.createdByStaffId, managerId)
    assert.equal(booking.staffNote, 'Birthday group')
    assert.equal(booking.customer.email, null)
    assert.equal(booking.customer.phone, '+92 300 5550000')
    assert.equal(booking.holdExpiresAt, null)
    assert.equal(booking.lane.id, demoVenue.lanes[0].id)
    assert.equal(
      booking.priceBreakdown.totalMinor,
      demoVenue.pricing.lanePerSessionMinor +
        demoVenue.pricing.shoeRentalPerPairMinor * 2,
    )

    const record = await prisma.booking.findUniqueOrThrow({
      where: {
        id: booking.bookingId,
      },
      include: {
        shoeReservations: true,
      },
    })

    assert.equal(record.status, 'confirmed')
    assert.equal(record.source, 'walk_in')
    assert.equal(record.startMode, 'scheduled')
    assert.equal(record.createdByStaffId, managerId)
    assert.equal(record.holdExpiresAt, null)
    assert.equal(record.email, null)
    assert.equal(record.shoeReservations.length, 1)
    assert.equal(record.shoeReservations[0]?.shoeSize, '9')
    assert.equal(record.shoeReservations[0]?.status, 'reserved')
    assert.equal(record.shoeReservations[0]?.expiresAt, null)

    const paymentCount = await prisma.payment.count({
      where: {
        bookingId: booking.bookingId,
      },
    })
    assert.equal(paymentCount, 0)

    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        action: 'booking.walk_in_created',
        entityId: booking.bookingId,
      },
    })
    assert.equal(audit.actorStaffId, managerId)
    assert.equal(audit.actorRole, 'manager')
    assert.equal(audit.entityType, 'Booking')

    const inventory = await prisma.shoeInventory.findUniqueOrThrow({
      where: {
        venueId_size: {
          venueId: demoVenue.id,
          size: '9',
        },
      },
    })
    assert.equal(inventory.reservedQuantity, 2)
  })

  test('removes the booked slot from public availability', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const availability = await getAvailability(testDate)
    const slot = availability.slots.find(
      (candidate) =>
        candidate.laneId === booking.lane.id &&
        candidate.startTime === firstStart.startTime,
    )

    assert.ok(slot)
    assert.equal(slot.available, false)
  })

  test('rejects invalid dates, party sizes, and shoe selections', async () => {
    const outOfWindow = await postWalkIn(
      makeScheduled({
        date: addCalendarDays(testDate, 30),
      }),
    )
    assert.equal(outOfWindow.status, 400)
    assert.equal(errorCode(outOfWindow), 'date_out_of_window')

    const tooManyBowlers = await postWalkIn(
      makeScheduled({
        partySize: demoVenue.maxBowlersPerLane + 1,
      }),
    )
    assert.equal(tooManyBowlers.status, 400)
    assert.equal(errorCode(tooManyBowlers), 'party_size_exceeds_maximum')

    const invalidShoe = await postWalkIn(
      makeScheduled({
        shoeSelections: [{ size: 'not-a-size', quantity: 1 }],
      }),
    )
    assert.equal(invalidShoe.status, 400)
    assert.equal(errorCode(invalidShoe), 'invalid_shoe_size')

    const insufficientShoes = await postWalkIn(
      makeScheduled({
        shoeSelections: [{ size: '8', quantity: 99 }],
      }),
    )
    assert.equal(insufficientShoes.status, 409)
    assert.equal(errorCode(insufficientShoes), 'insufficient_shoe_inventory')
  })

  test('rejects inactive lanes and active lane blocks', async () => {
    await prisma.lane.update({
      where: {
        id: demoVenue.lanes[1].id,
      },
      data: {
        status: 'maintenance',
      },
    })

    const maintenance = await postWalkIn(
      makeScheduled({
        laneId: demoVenue.lanes[1].id,
      }),
    )
    assert.equal(maintenance.status, 409)
    assert.equal(errorCode(maintenance), 'lane_not_bookable')

    await prisma.laneBlock.create({
      data: {
        venueId: demoVenue.id,
        laneId: demoVenue.lanes[0].id,
        reason: 'cleaning',
        startAt: new Date(thirdStart.startTime),
        endAt: new Date(thirdStart.cleanupEndTime),
        createdByStaffId: managerId,
      },
    })

    const blocked = await postWalkIn(
      makeScheduled({
        startTime: thirdStart.startTime,
      }),
    )
    assert.equal(blocked.status, 409)
    assert.equal(errorCode(blocked), 'lane_block_conflict')
  })

  test('prevents two walk-ins from taking the same lane slot', async () => {
    const body = makeScheduled({
      laneId: demoVenue.lanes[1].id,
      startTime: secondStart.startTime,
    })
    const results = await Promise.all([postWalkIn(body), postWalkIn(body)])
    const statuses = results.map((result) => result.status).sort()

    assert.deepEqual(statuses, [201, 409])
    const conflict = results.find((result) => result.status === 409)
    assert.ok(conflict)
    assert.equal(errorCode(conflict), 'lane_conflict')

    const count = await prisma.booking.count({
      where: {
        venueId: demoVenue.id,
        laneId: demoVenue.lanes[1].id,
        startAt: new Date(secondStart.startTime),
      },
    })
    assert.equal(count, 1)
  })

  test('creates an immediate walk-in or rejects a closed venue', async () => {
    const immediateStart = findImmediateBookingStart(demoVenue)

    if (!immediateStart) {
      const closed = await postWalkIn(makeImmediate())
      assert.equal(closed.status, 409)
      assert.equal(errorCode(closed), 'outside_opening_hours')
      return
    }

    const result = await postWalkIn(makeImmediate())
    const booking = parseWalkIn(result)

    assert.equal(booking.status, 'confirmed')
    assert.equal(booking.source, 'walk_in')
    assert.equal(booking.startMode, 'immediate')
    assert.equal(booking.holdExpiresAt, null)
    assert.ok(new Date(booking.startTime).getTime() <= Date.now() + 60_000)
    assert.equal(
      new Date(booking.cleanupEndTime).getTime() -
        new Date(booking.endTime).getTime(),
      demoVenue.cleanupDurationMinutes * 60_000,
    )
  })

  test('computes immediate starts only inside opening hours', () => {
    const opening = zonedDateTimeToUtc(
      testDate,
      parseTimeToMinutes(demoVenue.openingTime),
      demoVenue.timezone,
    )
    const closing = zonedDateTimeToUtc(
      testDate,
      parseTimeToMinutes(demoVenue.closingTime),
      demoVenue.timezone,
    )

    const duringDay = findImmediateBookingStart(
      demoVenue,
      new Date(opening.getTime() + 60 * 60_000),
    )
    assert.ok(duringDay)

    const tooLate = findImmediateBookingStart(
      demoVenue,
      new Date(closing.getTime() - 10 * 60_000),
    )
    assert.equal(tooLate, null)
  })

  test('rejects a scheduled start time that is not on the booking grid', async () => {
    const result = await postWalkIn(
      makeScheduled({
        startTime: new Date(
          new Date(fourthStart.startTime).getTime() + 60_000,
        ).toISOString(),
      }),
    )

    assert.equal(result.status, 400)
    assert.equal(errorCode(result), 'invalid_start_time')
  })

  test('requires authentication and payments.cash for cash collection', async () => {
    const bookingId = randomUUID()

    const unauthenticatedList = await getCashWalkIns('')
    assert.equal(unauthenticatedList.status, 401)
    assert.equal(errorCode(unauthenticatedList), 'authentication_required')

    const forbiddenList = await getCashWalkIns(staffCookie)
    assert.equal(forbiddenList.status, 403)
    assert.equal(errorCode(forbiddenList), 'forbidden')

    const unauthenticatedPayment = await postCashPayment(bookingId, '')
    assert.equal(unauthenticatedPayment.status, 401)
    assert.equal(errorCode(unauthenticatedPayment), 'authentication_required')

    const forbiddenPayment = await postCashPayment(bookingId, staffCookie)
    assert.equal(forbiddenPayment.status, 403)
    assert.equal(errorCode(forbiddenPayment), 'forbidden')
  })

  test('records cash from the booking snapshot and writes an audit event', async () => {
    const booking = parseWalkIn(
      await postWalkIn(
        makeScheduled({
          customer: {
            firstName: 'Cash',
            lastName: 'Guest',
          },
          shoeSelections: [{ size: '9', quantity: 2 }],
        }),
      ),
    )
    const amountMinor = booking.priceBreakdown.totalMinor

    const before = parseCashWalkIns(await getCashWalkIns())
    assert.equal(before.bookings.length, 1)
    assert.equal(before.bookings[0]?.bookingId, booking.bookingId)
    assert.equal(before.bookings[0]?.payment, null)

    await prisma.venue.update({
      where: {
        id: demoVenue.id,
      },
      data: {
        lanePriceMinor: demoVenue.pricing.lanePerSessionMinor + 100_000,
      },
    })

    const result = await postCashPayment(booking.bookingId)
    const response = parseCashPayment(result)

    assert.equal(response.bookingId, booking.bookingId)
    assert.equal(response.bookingStatus, 'confirmed')
    assert.equal(response.payment.status, 'succeeded')
    assert.equal(response.payment.provider, 'cash')
    assert.equal(response.payment.amountMinor, amountMinor)
    assert.equal(response.payment.currency, booking.priceBreakdown.currency)
    assert.ok(response.payment.paidAt)

    const bookingRecord = await prisma.booking.findUniqueOrThrow({
      where: {
        id: booking.bookingId,
      },
    })
    assert.equal(bookingRecord.status, 'confirmed')
    assert.equal(bookingRecord.snapshotTotalMinor, amountMinor)

    const paymentRecord = await prisma.payment.findUniqueOrThrow({
      where: {
        id: response.payment.paymentId,
      },
    })
    assert.equal(paymentRecord.bookingId, booking.bookingId)
    assert.equal(paymentRecord.amountMinor, amountMinor)
    assert.equal(paymentRecord.currency, booking.priceBreakdown.currency)
    assert.equal(paymentRecord.status, 'succeeded')
    assert.equal(paymentRecord.provider, 'cash')
    assert.match(paymentRecord.providerReference, /^cash_/)
    assert.ok(paymentRecord.paidAt)

    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        action: 'payment.cash_collected',
        entityId: response.payment.paymentId,
      },
    })
    const auditDetails = audit.details as Record<string, unknown>
    assert.equal(audit.actorStaffId, managerId)
    assert.equal(audit.actorRole, 'manager')
    assert.equal(audit.entityType, 'Payment')
    assert.equal(auditDetails.bookingId, booking.bookingId)
    assert.equal(auditDetails.amountMinor, amountMinor)
    assert.equal(auditDetails.currency, booking.priceBreakdown.currency)
    assert.equal(auditDetails.method, 'cash')
    assert.equal(auditDetails.staffId, managerId)

    const after = parseCashWalkIns(await getCashWalkIns())
    assert.equal(after.bookings.length, 1)
    assert.equal(after.bookings[0]?.payment?.status, 'succeeded')
    assert.equal(
      after.bookings[0]?.payment?.paymentId,
      response.payment.paymentId,
    )
  })

  test('settles a completed walk-in without changing its booking status', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))

    await prisma.booking.update({
      where: {
        id: booking.bookingId,
      },
      data: {
        status: 'completed',
      },
    })

    const result = await postCashPayment(booking.bookingId)
    const response = parseCashPayment(result)

    assert.equal(response.bookingStatus, 'completed')
    assert.equal(response.payment.status, 'succeeded')

    const bookingRecord = await prisma.booking.findUniqueOrThrow({
      where: {
        id: booking.bookingId,
      },
    })
    assert.equal(bookingRecord.status, 'completed')

    const listed = parseCashWalkIns(await getCashWalkIns())
    const listedBooking = listed.bookings.find(
      (candidate) => candidate.bookingId === booking.bookingId,
    )

    assert.equal(listedBooking?.status, 'completed')
    assert.equal(listedBooking?.paymentState, 'paid')
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.cash_collected',
          entityId: response.payment.paymentId,
        },
      }),
      1,
    )
  })

  test('repeated and concurrent cash collection is idempotent', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const results = await Promise.all([
      postCashPayment(booking.bookingId),
      postCashPayment(booking.bookingId),
      postCashPayment(booking.bookingId),
    ])
    const responses = results.map(parseCashPayment)
    const paymentIds = new Set(
      responses.map((response) => response.payment.paymentId),
    )

    assert.equal(paymentIds.size, 1)
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
          status: 'succeeded',
        },
      }),
      1,
    )
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.cash_collected',
          entityId: responses[0]!.payment.paymentId,
        },
      }),
      1,
    )
  })

  test('rejects cash collection for non-walk-in and ineligible bookings', async () => {
    const onlineBooking = await prisma.booking.create({
      data: {
        venueId: demoVenue.id,
        laneId: demoVenue.lanes[2].id,
        firstName: 'Online',
        lastName: 'Guest',
        email: 'online.guest@example.com',
        phone: '+92 300 1112223',
        startAt: new Date(secondStart.startTime),
        playEndAt: new Date(secondStart.endTime),
        blockEndAt: new Date(secondStart.cleanupEndTime),
        partySize: 1,
        status: 'confirmed',
        source: 'online',
        startMode: 'scheduled',
        snapshotCurrency: demoVenue.currency,
        snapshotLanePriceMinor: demoVenue.pricing.lanePerSessionMinor,
        snapshotLaneSubtotalMinor: demoVenue.pricing.lanePerSessionMinor,
        snapshotShoeRentalUnitPriceMinor:
          demoVenue.pricing.shoeRentalPerPairMinor,
        snapshotShoeRentalQuantity: 0,
        snapshotShoeRentalSubtotalMinor: 0,
        snapshotTotalMinor: demoVenue.pricing.lanePerSessionMinor,
      },
    })

    const onlineResult = await postCashPayment(onlineBooking.id)
    assert.equal(onlineResult.status, 409)
    assert.equal(errorCode(onlineResult), 'cash_payment_not_supported')
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: onlineBooking.id,
        },
      }),
      0,
    )

    const cancelledBooking = parseWalkIn(await postWalkIn(makeScheduled()))
    await prisma.booking.update({
      where: {
        id: cancelledBooking.bookingId,
      },
      data: {
        status: 'cancelled',
      },
    })

    const cancelledResult = await postCashPayment(
      cancelledBooking.bookingId,
    )
    assert.equal(cancelledResult.status, 409)
    assert.equal(errorCode(cancelledResult), 'booking_not_cash_payable')

    const missingResult = await postCashPayment(randomUUID())
    assert.equal(missingResult.status, 404)
    assert.equal(errorCode(missingResult), 'booking_not_found')

    const invalidResult = await postCashPayment('not-a-uuid')
    assert.equal(invalidResult.status, 400)
    assert.equal(errorCode(invalidResult), 'invalid_booking_id')

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.cash_collected',
        },
      }),
      0,
    )
  })

  test('rejects cash collection while a pending payment exists', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))

    const pendingPayment = await prisma.payment.create({
      data: {
        bookingId: booking.bookingId,
        amountMinor: booking.priceBreakdown.totalMinor,
        currency: booking.priceBreakdown.currency,
        status: 'pending',
        provider: 'cash',
        providerReference: `cash_${randomUUID()}`,
      },
    })

    const listed = parseCashWalkIns(await getCashWalkIns())
    const listedBooking = listed.bookings.find(
      (candidate) => candidate.bookingId === booking.bookingId,
    )

    assert.equal(listedBooking?.paymentState, 'pending')
    assert.equal(listedBooking?.payment?.paymentId, pendingPayment.id)
    assert.equal(listedBooking?.payment?.status, 'pending')

    const result = await postCashPayment(booking.bookingId)
    assert.equal(result.status, 409)
    assert.equal(errorCode(result), 'cash_payment_pending')
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
          status: 'succeeded',
        },
      }),
      0,
    )
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.cash_collected',
        },
      }),
      0,
    )
  })

  test('maps provider exceptions to cash_payment_failed and rolls back', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const throwingProvider: CashPaymentProvider = {
      name: 'throwing',
      createReference: (paymentId) => `throwing_${paymentId}`,
      async collectPayment() {
        throw new Error('The provider is unavailable.')
      },
    }

    await assert.rejects(
      collectCashPayment({
        venueId: demoVenue.id,
        bookingId: booking.bookingId,
        actor: managerActor(),
        provider: throwingProvider,
      }),
      (error: unknown) =>
        error instanceof CashPaymentError &&
        error.code === 'cash_payment_failed' &&
        error.statusCode === 502,
    )

    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
        },
      }),
      0,
    )
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.cash_collected',
        },
      }),
      0,
    )

    const bookingRecord = await prisma.booking.findUniqueOrThrow({
      where: {
        id: booking.bookingId,
      },
    })
    assert.equal(bookingRecord.status, 'confirmed')

    const listed = parseCashWalkIns(await getCashWalkIns())
    const listedBooking = listed.bookings.find(
      (candidate) => candidate.bookingId === booking.bookingId,
    )
    assert.equal(listedBooking?.paymentState, 'unpaid')
    assert.equal(listedBooking?.payment, null)
  })

  test('serves a secure payment link and rejects invalid or expired tokens', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const payment = parseWalkInPayment(
      await getWalkInPayment(booking.onlinePaymentToken),
    )

    assert.equal('bookingId' in payment, false)
    assert.equal(payment.status, 'confirmed')
    assert.equal(payment.paymentState, 'unpaid')
    assert.equal(payment.payment, null)
    assert.equal('email' in payment.customer, false)
    assert.equal('phone' in payment.customer, false)

    const invalid = await getWalkInPayment('not-a-token')
    assert.equal(invalid.status, 403)
    assert.equal(errorCode(invalid), 'payment_access_denied')

    const tampered = await getWalkInPayment(
      `${booking.onlinePaymentToken}x`,
    )
    assert.equal(tampered.status, 403)
    assert.equal(errorCode(tampered), 'payment_access_denied')

    const expiredToken = createWalkInPaymentToken(
      booking.bookingId,
      new Date(Date.now() - 1_000),
    )
    const expired = await getWalkInPayment(expiredToken)
    assert.equal(expired.status, 403)
    assert.equal(errorCode(expired), 'payment_access_denied')

    const unknownToken = createWalkInPaymentToken(
      randomUUID(),
      new Date(Date.now() + 60_000),
    )
    const unknown = await getWalkInPayment(unknownToken)
    assert.equal(unknown.status, 403)
    assert.equal(errorCode(unknown), 'payment_access_denied')
  })

  test('initiates a walk-in online payment without changing the booking status', async () => {
    const booking = parseWalkIn(
      await postWalkIn(
        makeScheduled({
          customer: {
            firstName: 'Online',
            lastName: 'Guest',
          },
        }),
      ),
    )
    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )

    assert.equal('bookingId' in checkout, false)
    assert.equal(checkout.bookingStatus, 'confirmed')
    assert.equal(checkout.payment.status, 'pending')
    assert.equal(
      checkout.payment.amountMinor,
      booking.priceBreakdown.totalMinor,
    )
    assert.equal(
      checkout.payment.currency,
      booking.priceBreakdown.currency,
    )
    assert.equal(checkout.payment.provider, 'simulated')
    assert.deepEqual(checkout.nextAction, {
      type: 'simulate_payment',
      paymentId: checkout.payment.paymentId,
    })

    const bookingRecord = await prisma.booking.findUniqueOrThrow({
      where: {
        id: booking.bookingId,
      },
    })
    assert.equal(bookingRecord.status, 'confirmed')
    assert.equal(bookingRecord.holdExpiresAt, null)

    const paymentRecord = await prisma.payment.findUniqueOrThrow({
      where: {
        id: checkout.payment.paymentId,
      },
    })
    assert.equal(paymentRecord.status, 'pending')
    assert.equal(paymentRecord.amountMinor, booking.priceBreakdown.totalMinor)

    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        action: 'payment.walk_in_online_initiated',
        entityId: checkout.payment.paymentId,
      },
    })
    const details = audit.details as Record<string, unknown>
    assert.equal(audit.actorStaffId, null)
    assert.equal(audit.entityType, 'Payment')
    assert.equal(details.bookingId, booking.bookingId)
    assert.equal(details.amountMinor, booking.priceBreakdown.totalMinor)
    assert.equal(details.method, 'online')
    assert.equal(details.source, 'walk_in')

    const listed = parseCashWalkIns(await getCashWalkIns())
    const listedBooking = listed.bookings.find(
      (candidate) => candidate.bookingId === booking.bookingId,
    )
    assert.equal(listedBooking?.paymentState, 'pending')
    assert.equal(
      listedBooking?.payment?.paymentId,
      checkout.payment.paymentId,
    )

    const publicCheckout = await postBookingCheckout(booking.bookingId)
    assert.equal(publicCheckout.status, 409)
    assert.equal(errorCode(publicCheckout), 'booking_already_confirmed')
  })

  test('reuses one pending payment for concurrent walk-in checkout requests', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const results = await Promise.all(
      Array.from({ length: 5 }, () =>
        postWalkInCheckout(booking.onlinePaymentToken),
      ),
    )

    for (const result of results) {
      assert.equal(result.status, 201)
    }

    const responses = results.map(parseWalkInCheckout)
    const paymentIds = new Set(
      responses.map((response) => response.payment.paymentId),
    )

    assert.equal(paymentIds.size, 1)
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
          status: 'pending',
        },
      }),
      1,
    )
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.walk_in_online_initiated',
          entityId: responses[0]!.payment.paymentId,
        },
      }),
      1,
    )
  })

  test('completes a walk-in online payment without changing booking status', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    const paymentId = checkout.payment.paymentId
    const completion = parseWalkInCompletion(
      await postWalkInSimulate(
        booking.onlinePaymentToken,
        paymentId,
        'succeed',
      ),
    )

    assert.equal('bookingId' in completion, false)
    assert.equal(completion.bookingStatus, 'confirmed')
    assert.equal(completion.payment.status, 'succeeded')
    assert.ok(completion.payment.paidAt)
    assert.equal(completion.payment.failureReason, null)

    const repeated = parseWalkInCompletion(
      await postWalkInSimulate(
        booking.onlinePaymentToken,
        paymentId,
        'succeed',
      ),
    )
    assert.equal(repeated.payment.paidAt, completion.payment.paidAt)

    const bookingRecord = await prisma.booking.findUniqueOrThrow({
      where: {
        id: booking.bookingId,
      },
    })
    assert.equal(bookingRecord.status, 'confirmed')

    const paymentRecord = await prisma.payment.findUniqueOrThrow({
      where: {
        id: paymentId,
      },
    })
    assert.equal(paymentRecord.status, 'succeeded')
    assert.equal(paymentRecord.provider, 'simulated')
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.walk_in_online_succeeded',
          entityId: paymentId,
        },
      }),
      1,
    )

    const details = parseWalkInPayment(
      await getWalkInPayment(booking.onlinePaymentToken),
    )
    assert.equal(details.paymentState, 'paid')
    assert.equal(details.payment?.status, 'succeeded')

    const cashResult = await postCashPayment(booking.bookingId)
    assert.equal(cashResult.status, 409)
    assert.equal(errorCode(cashResult), 'booking_already_paid')
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.cash_collected',
        },
      }),
      0,
    )
  })

  test('failed online payment keeps the booking confirmed and allows a retry', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const firstCheckout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    const failed = parseWalkInCompletion(
      await postWalkInSimulate(
        booking.onlinePaymentToken,
        firstCheckout.payment.paymentId,
        'fail',
      ),
    )

    assert.equal(failed.bookingStatus, 'confirmed')
    assert.equal(failed.payment.status, 'failed')
    assert.equal(failed.payment.failureReason, 'simulated_failure')

    const bookingRecord = await prisma.booking.findUniqueOrThrow({
      where: {
        id: booking.bookingId,
      },
    })
    assert.equal(bookingRecord.status, 'confirmed')

    const failedDetails = parseWalkInPayment(
      await getWalkInPayment(booking.onlinePaymentToken),
    )
    assert.equal(failedDetails.paymentState, 'unpaid')
    assert.equal(failedDetails.payment?.status, 'failed')

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.walk_in_online_failed',
          entityId: firstCheckout.payment.paymentId,
        },
      }),
      1,
    )

    const retryCheckout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    assert.notEqual(
      retryCheckout.payment.paymentId,
      firstCheckout.payment.paymentId,
    )

    const retry = parseWalkInCompletion(
      await postWalkInSimulate(
        booking.onlinePaymentToken,
        retryCheckout.payment.paymentId,
        'succeed',
      ),
    )
    assert.equal(retry.payment.status, 'succeeded')
    assert.equal(retry.bookingStatus, 'confirmed')

    const staleCompletion = await postWalkInSimulate(
      booking.onlinePaymentToken,
      firstCheckout.payment.paymentId,
      'succeed',
    )
    assert.equal(staleCompletion.status, 409)
    assert.equal(errorCode(staleCompletion), 'payment_already_final')
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
          status: 'succeeded',
        },
      }),
      1,
    )
  })

  test('failed online payment allows later cash collection and blocks stale online completion', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    const failed = parseWalkInCompletion(
      await postWalkInSimulate(
        booking.onlinePaymentToken,
        checkout.payment.paymentId,
        'cancel',
      ),
    )

    assert.equal(failed.payment.status, 'cancelled')

    const cash = parseCashPayment(
      await postCashPayment(booking.bookingId),
    )
    assert.equal(cash.bookingStatus, 'confirmed')
    assert.equal(cash.payment.provider, 'cash')
    assert.equal(cash.payment.status, 'succeeded')

    const staleCompletion = await postWalkInSimulate(
      booking.onlinePaymentToken,
      checkout.payment.paymentId,
      'succeed',
    )
    assert.equal(staleCompletion.status, 409)
    assert.equal(errorCode(staleCompletion), 'payment_already_final')

    const retryCheckout = await postWalkInCheckout(
      booking.onlinePaymentToken,
    )
    assert.equal(retryCheckout.status, 409)
    assert.equal(errorCode(retryCheckout), 'booking_already_paid')

    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
          status: 'succeeded',
        },
      }),
      1,
    )
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          action: 'payment.walk_in_online_succeeded',
        },
      }),
      0,
    )
  })

  test('pending online payment blocks cash and public payment-id completion', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )
    const paymentId = checkout.payment.paymentId

    const cashWhilePending = await postCashPayment(booking.bookingId)
    assert.equal(cashWhilePending.status, 409)
    assert.equal(errorCode(cashWhilePending), 'cash_payment_pending')

    const publicCompletion = await postPublicSimulate(
      paymentId,
      'succeed',
    )
    assert.equal(publicCompletion.status, 403)
    assert.equal(errorCode(publicCompletion), 'payment_access_denied')

    const completion = parseWalkInCompletion(
      await postWalkInSimulate(
        booking.onlinePaymentToken,
        paymentId,
        'succeed',
      ),
    )
    assert.equal(completion.payment.status, 'succeeded')

    const cashAfter = await postCashPayment(booking.bookingId)
    assert.equal(cashAfter.status, 409)
    assert.equal(errorCode(cashAfter), 'booking_already_paid')
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
          status: 'succeeded',
        },
      }),
      1,
    )
  })

  test('serializes concurrent cash and online settlement to one result', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const checkout = parseWalkInCheckout(
      await postWalkInCheckout(booking.onlinePaymentToken),
    )

    const [cashResult, onlineResult] = await Promise.all([
      postCashPayment(booking.bookingId),
      postWalkInSimulate(
        booking.onlinePaymentToken,
        checkout.payment.paymentId,
        'succeed',
      ),
    ])

    assert.equal(onlineResult.status, 200)
    assert.equal(cashResult.status, 409)
    assert.ok(
      ['booking_already_paid', 'cash_payment_pending'].includes(
        errorCode(cashResult),
      ),
    )
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
          status: 'succeeded',
        },
      }),
      1,
    )
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
          status: 'pending',
        },
      }),
      0,
    )
  })

  test('serializes concurrent online initiation and cash collection', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))
    const [checkoutResult, cashResult] = await Promise.all([
      postWalkInCheckout(booking.onlinePaymentToken),
      postCashPayment(booking.bookingId),
    ])
    const statuses = [checkoutResult.status, cashResult.status].sort()

    assert.deepEqual(statuses, [201, 409])
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
        },
      }),
      1,
    )

    if (cashResult.status === 201) {
      assert.equal(errorCode(checkoutResult), 'booking_already_paid')
    } else {
      assert.equal(errorCode(cashResult), 'cash_payment_pending')
    }
  })

  test('rejects a token from one walk-in for another walk-in payment', async () => {
    const first = parseWalkIn(await postWalkIn(makeScheduled()))
    const second = parseWalkIn(
      await postWalkIn(
        makeScheduled({
          laneId: demoVenue.lanes[1].id,
          startTime: secondStart.startTime,
        }),
      ),
    )
    const firstCheckout = parseWalkInCheckout(
      await postWalkInCheckout(first.onlinePaymentToken),
    )
    const secondCheckout = parseWalkInCheckout(
      await postWalkInCheckout(second.onlinePaymentToken),
    )

    const crossBooking = await postWalkInSimulate(
      first.onlinePaymentToken,
      secondCheckout.payment.paymentId,
      'succeed',
    )
    assert.equal(crossBooking.status, 403)
    assert.equal(errorCode(crossBooking), 'payment_access_denied')

    const firstPayment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: firstCheckout.payment.paymentId,
      },
    })
    const secondPayment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: secondCheckout.payment.paymentId,
      },
    })
    assert.equal(firstPayment.status, 'pending')
    assert.equal(secondPayment.status, 'pending')
  })

  test('rejects online payment for an ineligible walk-in', async () => {
    const booking = parseWalkIn(await postWalkIn(makeScheduled()))

    await prisma.booking.update({
      where: {
        id: booking.bookingId,
      },
      data: {
        status: 'cancelled',
      },
    })

    const checkout = await postWalkInCheckout(
      booking.onlinePaymentToken,
    )
    assert.equal(checkout.status, 409)
    assert.equal(errorCode(checkout), 'booking_not_online_payable')
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: booking.bookingId,
        },
      }),
      0,
    )
  })
})
