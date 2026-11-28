import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  demoVenue,
  staffBookingListResponseSchema,
  staffBookingSchema,
  staffSessionResponseSchema,
  type ApiErrorResponse,
  type StaffBooking,
  type StaffBookingListResponse,
  type StaffSessionResponse,
} from '@bowlbox/shared'

import { createApp } from './app.js'
import { hashPassword } from './auth/password.js'
import { prisma } from './db/prisma.js'

assert.ok(
  process.env.DATABASE_URL?.includes('bowlbox_test'),
  'API integration tests must only run against the isolated bowlbox_test database.',
)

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
let receptionistCookie = ''
let receptionistId = ''
let staffCookie = ''
let staffId = ''

const staffPassword = 'correct horse battery'
const managerEmail = `lifecycle-mgr-${randomUUID()}@example.com`
const receptionistEmail = `lifecycle-rec-${randomUUID()}@example.com`
const staffEmail = `lifecycle-stf-${randomUUID()}@example.com`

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

async function login(
  emailAddress: string,
  password = staffPassword,
): Promise<{ cookie: string; session: StaffSessionResponse }> {
  const result = await api(
    '/api/staff/auth/login',
    {
      method: 'POST',
      ...jsonBody({
        email: emailAddress,
        password,
      }),
    },
    '',
  )

  assert.equal(result.status, 200)
  return {
    cookie: sessionCookie(result),
    session: staffSessionResponseSchema.parse(result.body),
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

async function resetData(): Promise<void> {
  await resetAuditEvents()
  await prisma.laneBlock.deleteMany({
    where: { venueId: demoVenue.id },
  })
  await prisma.payment.deleteMany({
    where: { booking: { venueId: demoVenue.id } },
  })
  await prisma.shoeReservation.deleteMany({
    where: { booking: { venueId: demoVenue.id } },
  })
  await prisma.booking.deleteMany({
    where: { venueId: demoVenue.id },
  })
  await prisma.lane.updateMany({
    where: { venueId: demoVenue.id },
    data: { status: 'active' },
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

async function createTestBooking(input: {
  laneId?: string
  status?:
    | 'held'
    | 'pending_payment'
    | 'confirmed'
    | 'checked_in'
    | 'in_progress'
    | 'completed'
    | 'cancelled'
    | 'no_show'
  startAt: Date
  playEndAt?: Date
  blockEndAt?: Date
  actualStartAt?: Date | null
  actualEndAt?: Date | null
  partySize?: number
  shoeSize?: string
  shoeQuantity?: number
  shoeStatus?: 'reserved' | 'checked_out' | 'returned' | 'cancelled'
  paymentStatus?: 'pending' | 'succeeded' | 'failed' | 'cancelled'
}) {
  const laneId = input.laneId ?? demoVenue.lanes[0].id
  const status = input.status ?? 'confirmed'
  const playEndAt =
    input.playEndAt ??
    new Date(input.startAt.getTime() + demoVenue.playDurationMinutes * 60_000)
  const blockEndAt =
    input.blockEndAt ??
    new Date(
      playEndAt.getTime() + demoVenue.cleanupDurationMinutes * 60_000,
    )

  const booking = await prisma.booking.create({
    data: {
      venueId: demoVenue.id,
      laneId,
      firstName: 'Lifecycle',
      lastName: 'Tester',
      email: 'lifecycle.tester@example.com',
      phone: '+15551234567',
      startAt: input.startAt,
      playEndAt,
      blockEndAt,
      partySize: input.partySize ?? 2,
      status,
      actualStartAt: input.actualStartAt ?? null,
      actualEndAt: input.actualEndAt ?? null,
      snapshotCurrency: demoVenue.currency,
      snapshotLanePriceMinor: demoVenue.pricing.lanePerSessionMinor,
      snapshotLaneSubtotalMinor: demoVenue.pricing.lanePerSessionMinor,
      snapshotShoeRentalUnitPriceMinor:
        demoVenue.pricing.shoeRentalPerPairMinor,
      snapshotShoeRentalQuantity: input.shoeQuantity ?? 0,
      snapshotShoeRentalSubtotalMinor:
        (input.shoeQuantity ?? 0) * demoVenue.pricing.shoeRentalPerPairMinor,
      snapshotTotalMinor:
        demoVenue.pricing.lanePerSessionMinor +
        (input.shoeQuantity ?? 0) * demoVenue.pricing.shoeRentalPerPairMinor,
    },
  })

  if (input.shoeQuantity && input.shoeQuantity > 0) {
    const size = input.shoeSize ?? demoVenue.shoeSizes[0].size
    const shoeStatus = input.shoeStatus ?? 'reserved'

    await prisma.shoeReservation.create({
      data: {
        venueId: demoVenue.id,
        bookingId: booking.id,
        shoeSize: size,
        quantity: input.shoeQuantity,
        status: shoeStatus,
      },
    })

    if (shoeStatus === 'reserved') {
      await prisma.shoeInventory.update({
        where: { venueId_size: { venueId: demoVenue.id, size } },
        data: { reservedQuantity: { increment: input.shoeQuantity } },
      })
    } else if (shoeStatus === 'checked_out') {
      await prisma.shoeInventory.update({
        where: { venueId_size: { venueId: demoVenue.id, size } },
        data: { checkedOutQuantity: { increment: input.shoeQuantity } },
      })
    }
  }

  if (input.paymentStatus) {
    await prisma.payment.create({
      data: {
        bookingId: booking.id,
        amountMinor: booking.snapshotTotalMinor,
        currency: booking.snapshotCurrency,
        provider: 'simulated',
        providerReference: `ref-${randomUUID()}`,
        status: input.paymentStatus,
        paidAt: input.paymentStatus === 'succeeded' ? new Date() : null,
      },
    })
  }

  return booking
}

describe('booking lifecycle, shoe handling, and lane cleaning', { concurrency: false }, () => {
  before(async () => {
    const pHash = await hashPassword(staffPassword)

    const manager = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: managerEmail,
        displayName: 'Lifecycle Manager',
        passwordHash: pHash,
        role: 'manager',
      },
    })
    managerId = manager.id

    const receptionist = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: receptionistEmail,
        displayName: 'Lifecycle Receptionist',
        passwordHash: pHash,
        role: 'receptionist',
      },
    })
    receptionistId = receptionist.id

    const staff = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: staffEmail,
        displayName: 'Lifecycle Lane Staff',
        passwordHash: pHash,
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

    managerCookie = (await login(managerEmail)).cookie
    receptionistCookie = (await login(receptionistEmail)).cookie
    staffCookie = (await login(staffEmail)).cookie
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

    await resetData()
    await prisma.staffUser.deleteMany({
      where: { id: { in: [managerId, receptionistId, staffId] } },
    })
    await prisma.$disconnect()
  })

  beforeEach(async () => {
    await resetData()
  })

  test('GET /api/staff/bookings returns bookings with lifecycle actions and shoe state', async () => {
    const now = new Date()
    const startAt = new Date(now.getTime() + 15 * 60_000) // 15m in future -> in check-in window
    const booking = await createTestBooking({
      startAt,
      shoeQuantity: 2,
      shoeStatus: 'reserved',
      paymentStatus: 'succeeded',
    })

    const res = await api('/api/staff/bookings')
    assert.equal(res.status, 200)

    const list = staffBookingListResponseSchema.parse(res.body) as StaffBookingListResponse
    const found = list.bookings.find((b) => b.bookingId === booking.id)
    assert.ok(found)
    assert.equal(found.status, 'confirmed')
    assert.equal(found.paymentState, 'paid')
    assert.equal(found.shoeState, 'reserved')
    assert.equal(found.actions.canCheckIn, true)
    assert.equal(found.actions.canStart, false)
    assert.equal(found.actions.canIssueShoes, true)
    assert.equal(found.actions.canReturnShoes, false)
    assert.equal(found.actions.canCancel, true)
  })

  test('check-in window enforcement: rejects before 30m, allows inside, rejects after 10m grace period', async () => {
    const now = new Date()

    // Case 1: 45 minutes in future -> too early
    const earlyBooking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: new Date(now.getTime() + 45 * 60_000),
      paymentStatus: 'succeeded',
    })
    const earlyRes = await api(`/api/staff/bookings/${earlyBooking.id}/check-in`, {
      method: 'POST',
    })
    assert.equal(earlyRes.status, 409)
    assert.equal(errorCode(earlyRes), 'check_in_too_early')

    // Case 2: 20 minutes in future -> valid check-in
    const validBooking = await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: new Date(now.getTime() + 20 * 60_000),
      paymentStatus: 'succeeded',
    })
    const validRes = await api(`/api/staff/bookings/${validBooking.id}/check-in`, {
      method: 'POST',
    })
    assert.equal(validRes.status, 200)
    const validBody = staffBookingSchema.parse(validRes.body) as StaffBooking
    assert.equal(validBody.status, 'checked_in')
    assert.equal(validBody.actions.canStart, true)

    // Verify audit event
    const audit = await prisma.auditEvent.findFirst({
      where: {
        entityId: validBooking.id,
        action: 'booking.checked_in',
      },
    })
    assert.ok(audit)
    assert.equal(audit.actorRole, 'manager')

    // Case 3: 5 minutes after startAt -> within 10m grace period -> allows check-in
    const graceBooking = await createTestBooking({
      laneId: demoVenue.lanes[2].id,
      startAt: new Date(now.getTime() - 5 * 60_000),
      paymentStatus: 'succeeded',
    })
    const graceRes = await api(`/api/staff/bookings/${graceBooking.id}/check-in`, {
      method: 'POST',
    })
    assert.equal(graceRes.status, 200)
    assert.equal((graceRes.body as StaffBooking).status, 'checked_in')

    // Case 4: 25 minutes after startAt -> grace period expired -> rejects check-in
    const lateBooking = await createTestBooking({
      laneId: demoVenue.lanes[3].id,
      startAt: new Date(now.getTime() - 25 * 60_000),
      paymentStatus: 'succeeded',
    })
    const lateRes = await api(`/api/staff/bookings/${lateBooking.id}/check-in`, {
      method: 'POST',
    })
    assert.equal(lateRes.status, 409)
    assert.equal(errorCode(lateRes), 'check_in_window_passed')
  })

  test('session start requires checked_in status, active lane, and no active lane blocks', async () => {
    const now = new Date()

    // Rejects starting a confirmed booking that hasn't checked in
    const confirmedBooking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: new Date(now.getTime() + 10 * 60_000),
      status: 'confirmed',
    })
    const unstartedRes = await api(`/api/staff/bookings/${confirmedBooking.id}/start`, {
      method: 'POST',
    })
    assert.equal(unstartedRes.status, 409)
    assert.equal(errorCode(unstartedRes), 'invalid_booking_status')

    // Prepare checked_in booking on lane 1
    const booking = await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: new Date(now.getTime() + 10 * 60_000),
      status: 'checked_in',
    })

    // Rejects if lane is inactive or maintenance
    await prisma.lane.update({
      where: { id: booking.laneId },
      data: { status: 'maintenance' },
    })
    const maintRes = await api(`/api/staff/bookings/${booking.id}/start`, {
      method: 'POST',
    })
    assert.equal(maintRes.status, 409)
    assert.equal(errorCode(maintRes), 'lane_not_active')

    // Restore lane status to active
    await prisma.lane.update({
      where: { id: booking.laneId },
      data: { status: 'active' },
    })

    // Rejects if lane has an active block
    const block = await prisma.laneBlock.create({
      data: {
        venueId: demoVenue.id,
        laneId: booking.laneId,
        reason: 'maintenance',
        startAt: new Date(now.getTime() - 10 * 60_000),
        endAt: new Date(now.getTime() + 60 * 60_000),
        createdByStaffId: managerId,
      },
    })
    const blockedRes = await api(`/api/staff/bookings/${booking.id}/start`, {
      method: 'POST',
    })
    assert.equal(blockedRes.status, 409)
    assert.equal(errorCode(blockedRes), 'lane_blocked')

    // End the block
    await prisma.laneBlock.update({
      where: { id: block.id },
      data: { endedAt: new Date(), endedByStaffId: managerId },
    })

    // Successfully start session
    const startRes = await api(`/api/staff/bookings/${booking.id}/start`, {
      method: 'POST',
    })
    assert.equal(startRes.status, 200)
    const started = staffBookingSchema.parse(startRes.body) as StaffBooking
    assert.equal(started.status, 'in_progress')
    assert.ok(started.actualStartAt)
    assert.equal(started.actions.canComplete, true)

    // Verify audit event
    const audit = await prisma.auditEvent.findFirst({
      where: {
        entityId: booking.id,
        action: 'booking.session_started',
      },
    })
    assert.ok(audit)
  })

  test('session completion records actualEndAt, sets completed, and creates cleaning LaneBlock', async () => {
    const now = new Date()
    const booking = await createTestBooking({
      startAt: new Date(now.getTime() - 20 * 60_000),
      playEndAt: new Date(now.getTime() + 10 * 60_000),
      blockEndAt: new Date(now.getTime() + 15 * 60_000),
      actualStartAt: new Date(now.getTime() - 18 * 60_000),
      status: 'in_progress',
    })

    const completeRes = await api(`/api/staff/bookings/${booking.id}/complete`, {
      method: 'POST',
    })
    assert.equal(completeRes.status, 200)
    const completed = staffBookingSchema.parse(completeRes.body) as StaffBooking
    assert.equal(completed.status, 'completed')
    assert.ok(completed.actualEndAt)

    // Check that cleaning LaneBlock was created transactionally
    const cleaningBlock = await prisma.laneBlock.findFirst({
      where: {
        venueId: demoVenue.id,
        laneId: booking.laneId,
        reason: 'cleaning',
      },
    })
    assert.ok(cleaningBlock, 'Cleaning LaneBlock must be created upon session completion.')
    assert.equal(cleaningBlock.note, `Session cleanup for booking ${booking.id}`)

    // Check audit events for both completion and cleaning block
    const completionAudit = await prisma.auditEvent.findFirst({
      where: { entityId: booking.id, action: 'booking.session_completed' },
    })
    assert.ok(completionAudit)

    const blockAudit = await prisma.auditEvent.findFirst({
      where: { entityId: cleaningBlock.id, action: 'lane.block_created' },
    })
    assert.ok(blockAudit)

    // Calling complete on an already completed session is idempotent and does not create duplicate blocks
    const retryRes = await api(`/api/staff/bookings/${booking.id}/complete`, {
      method: 'POST',
    })
    assert.equal(retryRes.status, 200)
    const blocksCount = await prisma.laneBlock.count({
      where: { venueId: demoVenue.id, laneId: booking.laneId, reason: 'cleaning' },
    })
    assert.equal(blocksCount, 1)
  })

  test('shoe handling: issue rental shoes moves reserved to checked_out and updates inventory; return shoes restores stock', async () => {
    const size = demoVenue.shoeSizes[0].size
    const now = new Date()
    const booking = await createTestBooking({
      startAt: new Date(now.getTime() + 15 * 60_000),
      status: 'checked_in',
      shoeSize: size,
      shoeQuantity: 2,
      shoeStatus: 'reserved',
      paymentStatus: 'succeeded',
    })

    const reservedInv = await prisma.shoeInventory.findUniqueOrThrow({
      where: { venueId_size: { venueId: demoVenue.id, size } },
    })
    assert.equal(reservedInv.reservedQuantity, 2)
    assert.equal(reservedInv.checkedOutQuantity, 0)

    // Issue shoes
    const issueRes = await api(`/api/staff/bookings/${booking.id}/shoes/issue`, {
      method: 'POST',
    })
    assert.equal(issueRes.status, 200)
    const issuedBody = staffBookingSchema.parse(issueRes.body) as StaffBooking
    assert.equal(issuedBody.shoeState, 'checked_out')

    const afterIssueInv = await prisma.shoeInventory.findUniqueOrThrow({
      where: { venueId_size: { venueId: demoVenue.id, size } },
    })
    assert.equal(afterIssueInv.reservedQuantity, 0)
    assert.equal(afterIssueInv.checkedOutQuantity, 2)

    // Check shoes.issued audit event
    const issueAudit = await prisma.auditEvent.findFirst({
      where: { entityId: booking.id, action: 'shoes.issued' },
    })
    assert.ok(issueAudit)

    // Re-issuing when none are reserved returns idempotent result
    const secondIssue = await api(`/api/staff/bookings/${booking.id}/shoes/issue`, {
      method: 'POST',
    })
    assert.equal(secondIssue.status, 200)

    // Return shoes
    const returnRes = await api(`/api/staff/bookings/${booking.id}/shoes/return`, {
      method: 'POST',
    })
    assert.equal(returnRes.status, 200)
    const returnedBody = staffBookingSchema.parse(returnRes.body) as StaffBooking
    assert.equal(returnedBody.shoeState, 'returned')

    const afterReturnInv = await prisma.shoeInventory.findUniqueOrThrow({
      where: { venueId_size: { venueId: demoVenue.id, size } },
    })
    assert.equal(afterReturnInv.reservedQuantity, 0)
    assert.equal(afterReturnInv.checkedOutQuantity, 0)

    // Check shoes.returned audit event
    const returnAudit = await prisma.auditEvent.findFirst({
      where: { entityId: booking.id, action: 'shoes.returned' },
    })
    assert.ok(returnAudit)

    // Re-returning when already returned returns idempotent result
    const secondReturn = await api(`/api/staff/bookings/${booking.id}/shoes/return`, {
      method: 'POST',
    })
    assert.equal(secondReturn.status, 200)

    // Attempting to return shoes on a booking that has no shoes returns 409 no_shoes_to_return
    const noShoeBooking = await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: new Date(now.getTime() + 15 * 60_000),
      status: 'checked_in',
      shoeQuantity: 0,
    })
    const noShoeReturn = await api(`/api/staff/bookings/${noShoeBooking.id}/shoes/return`, {
      method: 'POST',
    })
    assert.equal(noShoeReturn.status, 409)
    assert.equal(errorCode(noShoeReturn), 'no_shoes_to_return')
  })

  test('cancellation releases reserved shoes, cancels pending payment, and rejects in-progress bookings', async () => {
    const size = demoVenue.shoeSizes[0].size
    const now = new Date()

    const booking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: new Date(now.getTime() + 20 * 60_000),
      status: 'confirmed',
      shoeSize: size,
      shoeQuantity: 3,
      shoeStatus: 'reserved',
      paymentStatus: 'pending',
    })

    const cancelRes = await api(`/api/staff/bookings/${booking.id}/cancel`, {
      method: 'POST',
      ...jsonBody({ reason: 'Guest car breakdown' }),
    })
    assert.equal(cancelRes.status, 200)
    const cancelledBody = staffBookingSchema.parse(cancelRes.body) as StaffBooking
    assert.equal(cancelledBody.status, 'cancelled')

    // Reserved shoes released back to available inventory
    const inv = await prisma.shoeInventory.findUniqueOrThrow({
      where: { venueId_size: { venueId: demoVenue.id, size } },
    })
    assert.equal(inv.reservedQuantity, 0)

    const res = await prisma.shoeReservation.findFirst({
      where: { bookingId: booking.id },
    })
    assert.equal(res?.status, 'cancelled')

    // Pending payment cancelled
    const payment = await prisma.payment.findFirst({
      where: { bookingId: booking.id },
    })
    assert.equal(payment?.status, 'cancelled')
    assert.equal(payment?.failureReason, 'booking_cancelled')

    // Audit event written with cancellation reason
    const audit = await prisma.auditEvent.findFirst({
      where: { entityId: booking.id, action: 'booking.cancelled' },
    })
    assert.ok(audit)
    assert.equal(
      (audit.details as Record<string, unknown>).reason,
      'Guest car breakdown',
    )

    // In-progress sessions cannot be cancelled
    const inProgressBooking = await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: new Date(now.getTime() - 10 * 60_000),
      status: 'in_progress',
      actualStartAt: new Date(now.getTime() - 8 * 60_000),
    })
    const inProgressCancel = await api(
      `/api/staff/bookings/${inProgressBooking.id}/cancel`,
      { method: 'POST' },
    )
    assert.equal(inProgressCancel.status, 409)
    assert.equal(errorCode(inProgressCancel), 'invalid_booking_status')
  })

  test('no-show enforces 10-minute grace period, releases reserved shoes, and marks no_show', async () => {
    const size = demoVenue.shoeSizes[0].size
    const now = new Date()

    // 1. Within grace period (e.g., 5 minutes after start) -> rejects no-show
    const activeGraceBooking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: new Date(now.getTime() - 5 * 60_000),
      status: 'confirmed',
      shoeQuantity: 0,
      paymentStatus: 'pending',
    })
    const prematureRes = await api(
      `/api/staff/bookings/${activeGraceBooking.id}/no-show`,
      { method: 'POST' },
    )
    assert.equal(prematureRes.status, 409)
    assert.equal(errorCode(prematureRes), 'no_show_grace_period_active')

    // 2. Past grace period (e.g., 15 minutes after start) -> allows no-show
    const pastGraceBooking = await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: new Date(now.getTime() - 15 * 60_000),
      status: 'confirmed',
      shoeSize: size,
      shoeQuantity: 2,
      shoeStatus: 'reserved',
      paymentStatus: 'pending',
    })
    const noShowRes = await api(
      `/api/staff/bookings/${pastGraceBooking.id}/no-show`,
      { method: 'POST' },
    )
    assert.equal(noShowRes.status, 200)
    const body = staffBookingSchema.parse(noShowRes.body) as StaffBooking
    assert.equal(body.status, 'no_show')

    // Reserved shoes released
    const inv = await prisma.shoeInventory.findUniqueOrThrow({
      where: { venueId_size: { venueId: demoVenue.id, size } },
    })
    assert.equal(inv.reservedQuantity, 0)

    // Pending payment cancelled
    const payment = await prisma.payment.findFirst({
      where: { bookingId: pastGraceBooking.id },
    })
    assert.equal(payment?.status, 'cancelled')
    assert.equal(payment?.failureReason, 'no_show')

    // Audit event written
    const audit = await prisma.auditEvent.findFirst({
      where: { entityId: pastGraceBooking.id, action: 'booking.marked_no_show' },
    })
    assert.ok(audit)
  })

  test('concurrency safety: concurrent check-ins and concurrent session starts', async () => {
    const now = new Date()
    const booking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: new Date(now.getTime() + 10 * 60_000),
      status: 'confirmed',
      paymentStatus: 'succeeded',
    })

    // Two concurrent check-in requests
    const [checkIn1, checkIn2] = await Promise.all([
      api(`/api/staff/bookings/${booking.id}/check-in`, { method: 'POST' }, receptionistCookie),
      api(`/api/staff/bookings/${booking.id}/check-in`, { method: 'POST' }, staffCookie),
    ])

    // Both should return 200 (one performs check-in, the other returns idempotent state)
    assert.equal(checkIn1.status, 200)
    assert.equal(checkIn2.status, 200)

    const finalBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    })
    assert.equal(finalBooking.status, 'checked_in')

    // Two concurrent session start requests
    const [start1, start2] = await Promise.all([
      api(`/api/staff/bookings/${booking.id}/start`, { method: 'POST' }, receptionistCookie),
      api(`/api/staff/bookings/${booking.id}/start`, { method: 'POST' }, staffCookie),
    ])

    assert.equal(start1.status, 200)
    assert.equal(start2.status, 200)

    const startedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    })
    assert.equal(startedBooking.status, 'in_progress')
    assert.ok(startedBooking.actualStartAt)
  })

  test('concurrency safety: simultaneous session completions create exactly one cleaning block', async () => {
    const now = new Date()
    const booking = await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: new Date(now.getTime() - 20 * 60_000),
      playEndAt: new Date(now.getTime() + 10 * 60_000),
      blockEndAt: new Date(now.getTime() + 15 * 60_000),
      actualStartAt: new Date(now.getTime() - 19 * 60_000),
      status: 'in_progress',
    })

    const [complete1, complete2] = await Promise.all([
      api(`/api/staff/bookings/${booking.id}/complete`, { method: 'POST' }, receptionistCookie),
      api(`/api/staff/bookings/${booking.id}/complete`, { method: 'POST' }, staffCookie),
    ])

    assert.equal(complete1.status, 200)
    assert.equal(complete2.status, 200)

    const finalBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    })
    assert.equal(finalBooking.status, 'completed')
    assert.ok(finalBooking.actualEndAt)

    const blocks = await prisma.laneBlock.findMany({
      where: {
        venueId: demoVenue.id,
        laneId: booking.laneId,
        reason: 'cleaning',
      },
    })
    assert.equal(blocks.length, 1, 'Only one cleaning block should be created even under concurrent completion.')
  })

  test('concurrency safety: completion racing with cancellation preserves completion', async () => {
    const now = new Date()
    const booking = await createTestBooking({
      laneId: demoVenue.lanes[2].id,
      startAt: new Date(now.getTime() - 15 * 60_000),
      playEndAt: new Date(now.getTime() + 15 * 60_000),
      blockEndAt: new Date(now.getTime() + 20 * 60_000),
      actualStartAt: new Date(now.getTime() - 14 * 60_000),
      status: 'in_progress',
    })

    const [completeRes, cancelRes] = await Promise.all([
      api(`/api/staff/bookings/${booking.id}/complete`, { method: 'POST' }, receptionistCookie),
      api(`/api/staff/bookings/${booking.id}/cancel`, { method: 'POST' }, managerCookie),
    ])

    // Complete must succeed (in_progress can complete). Cancel must fail with 409 because in_progress cannot cancel.
    assert.equal(completeRes.status, 200)
    assert.equal(cancelRes.status, 409)

    const finalBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    })
    assert.equal(finalBooking.status, 'completed')
  })

  test('concurrency safety: cancellation racing with check-in results in a deterministic valid state', async () => {
    const now = new Date()
    const booking = await createTestBooking({
      laneId: demoVenue.lanes[3].id,
      startAt: new Date(now.getTime() + 15 * 60_000),
      status: 'confirmed',
      paymentStatus: 'succeeded',
    })

    const [checkInRes, cancelRes] = await Promise.all([
      api(`/api/staff/bookings/${booking.id}/check-in`, { method: 'POST' }, receptionistCookie),
      api(`/api/staff/bookings/${booking.id}/cancel`, { method: 'POST' }, managerCookie),
    ])

    assert.ok(checkInRes.status === 200 || checkInRes.status === 409)
    assert.ok(cancelRes.status === 200 || cancelRes.status === 409)

    // Either:
    // A) check-in wins -> 200, cancel also cancels checked_in -> 200 (final: cancelled)
    // B) cancel wins -> 200 (status: cancelled), check-in sees cancelled -> 409
    // In both cases, the final state in DB must be valid and no unhandled error occurs.
    const finalBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    })
    assert.ok(
      finalBooking.status === 'cancelled' || finalBooking.status === 'checked_in',
      `Booking ended up in valid state: ${finalBooking.status}`,
    )
  })

  test('concurrency safety: duplicate shoe issuance and returns maintain exact inventory counts', async () => {
    const size = demoVenue.shoeSizes[0].size
    const now = new Date()
    const booking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: new Date(now.getTime() + 20 * 60_000),
      status: 'checked_in',
      shoeSize: size,
      shoeQuantity: 4,
      shoeStatus: 'reserved',
      paymentStatus: 'succeeded',
    })

    // Concurrent duplicate issue requests
    const [issue1, issue2] = await Promise.all([
      api(`/api/staff/bookings/${booking.id}/shoes/issue`, { method: 'POST' }, receptionistCookie),
      api(`/api/staff/bookings/${booking.id}/shoes/issue`, { method: 'POST' }, staffCookie),
    ])

    assert.equal(issue1.status, 200)
    assert.equal(issue2.status, 200)

    const invAfterIssue = await prisma.shoeInventory.findUniqueOrThrow({
      where: { venueId_size: { venueId: demoVenue.id, size } },
    })
    assert.equal(invAfterIssue.reservedQuantity, 0)
    assert.equal(invAfterIssue.checkedOutQuantity, 4)

    // Concurrent duplicate return requests
    const [ret1, ret2] = await Promise.all([
      api(`/api/staff/bookings/${booking.id}/shoes/return`, { method: 'POST' }, receptionistCookie),
      api(`/api/staff/bookings/${booking.id}/shoes/return`, { method: 'POST' }, staffCookie),
    ])

    assert.equal(ret1.status, 200)
    assert.equal(ret2.status, 200)

    const invAfterReturn = await prisma.shoeInventory.findUniqueOrThrow({
      where: { venueId_size: { venueId: demoVenue.id, size } },
    })
    assert.equal(invAfterReturn.reservedQuantity, 0)
    assert.equal(invAfterReturn.checkedOutQuantity, 0)
  })

  test('lane cleaning: always receives full cleanupDurationMinutes without clamping even when next booking starts earlier', async () => {
    const now = new Date()
    const currentBooking = await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: new Date(now.getTime() - 40 * 60_000),
      playEndAt: new Date(now.getTime() - 10 * 60_000),
      blockEndAt: new Date(now.getTime() - 5 * 60_000),
      actualStartAt: new Date(now.getTime() - 39 * 60_000),
      status: 'in_progress',
    })

    // Next booking starts only 2 minutes after now (before standard 5-minute cleanup ends)
    const nextStart = new Date(now.getTime() + 2 * 60_000)
    const nextBooking = await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: nextStart,
      playEndAt: new Date(nextStart.getTime() + 30 * 60_000),
      blockEndAt: new Date(nextStart.getTime() + 35 * 60_000),
      status: 'confirmed',
    })

    const completeRes = await api(
      `/api/staff/bookings/${currentBooking.id}/complete`,
      { method: 'POST' },
    )
    assert.equal(completeRes.status, 200)

    const cleaningBlock = await prisma.laneBlock.findFirst({
      where: {
        venueId: demoVenue.id,
        laneId: currentBooking.laneId,
        reason: 'cleaning',
      },
    })
    assert.ok(cleaningBlock, 'Cleaning block must be created on session completion.')

    // Required cleanup duration must ALWAYS be preserved (not clamped to nextStart)
    const durationMs = cleaningBlock.endAt.getTime() - cleaningBlock.startAt.getTime()
    assert.equal(
      durationMs,
      demoVenue.cleanupDurationMinutes * 60_000,
      `Cleaning duration must be full ${demoVenue.cleanupDurationMinutes} minutes.`,
    )
    assert.ok(
      cleaningBlock.endAt.getTime() > nextStart.getTime(),
      'Cleaning block endAt must NOT be clamped to next booking start time.',
    )

    // Audit event must record conflictWithBookingId
    const audit = await prisma.auditEvent.findFirst({
      where: {
        venueId: demoVenue.id,
        action: 'lane.block_created',
        entityId: cleaningBlock.id,
      },
    })
    assert.ok(audit, 'Audit event for cleaning block creation must exist.')
    const details = audit.details as Record<string, unknown>
    assert.equal(details.conflictWithBookingId, nextBooking.id)
  })

  test('lane cleaning: next booking cannot start while cleaning block is active (409 lane_blocked), and starts successfully once cleaning ends', async () => {
    const now = new Date()
    const currentBooking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: new Date(now.getTime() - 35 * 60_000),
      playEndAt: new Date(now.getTime() - 5 * 60_000),
      blockEndAt: new Date(now.getTime()),
      actualStartAt: new Date(now.getTime() - 34 * 60_000),
      status: 'in_progress',
    })

    const nextStart = new Date(now.getTime() + 1 * 60_000)
    const nextBooking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: nextStart,
      playEndAt: new Date(nextStart.getTime() + 30 * 60_000),
      blockEndAt: new Date(nextStart.getTime() + 35 * 60_000),
      status: 'checked_in',
    })

    // Complete session -> full cleaning block created
    const completeRes = await api(
      `/api/staff/bookings/${currentBooking.id}/complete`,
      { method: 'POST' },
    )
    assert.equal(completeRes.status, 200)

    const cleaningBlock = await prisma.laneBlock.findFirst({
      where: {
        venueId: demoVenue.id,
        laneId: currentBooking.laneId,
        reason: 'cleaning',
      },
    })
    assert.ok(cleaningBlock)

    // Attempting to start next booking while cleaning block is active must fail with 409 lane_blocked
    const startBlockedRes = await api(
      `/api/staff/bookings/${nextBooking.id}/start`,
      { method: 'POST' },
    )
    assert.equal(startBlockedRes.status, 409)
    assert.equal(errorCode(startBlockedRes), 'lane_blocked')

    // Simulate cleaning block completion by ending it
    await prisma.laneBlock.update({
      where: { id: cleaningBlock.id },
      data: { endedAt: new Date() },
    })

    // Once cleaning block ends, next session can start successfully
    const startSuccessRes = await api(
      `/api/staff/bookings/${nextBooking.id}/start`,
      { method: 'POST' },
    )
    assert.equal(startSuccessRes.status, 200)
    assert.equal((startSuccessRes.body as StaffBooking).status, 'in_progress')
  })

  test('lane cleaning: session completed after next booking scheduled start still creates full cleaning block and detects conflict', async () => {
    const now = new Date()
    const overdueBooking = await createTestBooking({
      laneId: demoVenue.lanes[2].id,
      startAt: new Date(now.getTime() - 60 * 60_000),
      playEndAt: new Date(now.getTime() - 10 * 60_000),
      blockEndAt: new Date(now.getTime() - 5 * 60_000),
      actualStartAt: new Date(now.getTime() - 59 * 60_000),
      status: 'in_progress',
    })

    // Next booking's start time was 5 minutes ago (in the past), but blockEndAt is in the future
    const pastStart = new Date(now.getTime() - 5 * 60_000)
    const delayedNext = await createTestBooking({
      laneId: demoVenue.lanes[2].id,
      startAt: pastStart,
      playEndAt: new Date(pastStart.getTime() + 30 * 60_000),
      blockEndAt: new Date(pastStart.getTime() + 35 * 60_000),
      status: 'confirmed',
    })

    const completeRes = await api(
      `/api/staff/bookings/${overdueBooking.id}/complete`,
      { method: 'POST' },
    )
    assert.equal(completeRes.status, 200)

    const cleaningBlock = await prisma.laneBlock.findFirst({
      where: {
        venueId: demoVenue.id,
        laneId: overdueBooking.laneId,
        reason: 'cleaning',
      },
    })
    assert.ok(cleaningBlock, 'Cleaning block must be created even if next booking was already scheduled.')

    const durationMs = cleaningBlock.endAt.getTime() - cleaningBlock.startAt.getTime()
    assert.equal(
      durationMs,
      demoVenue.cleanupDurationMinutes * 60_000,
      'Full cleaning duration must start at completion time.',
    )

    const audit = await prisma.auditEvent.findFirst({
      where: {
        venueId: demoVenue.id,
        action: 'lane.block_created',
        entityId: cleaningBlock.id,
      },
    })
    assert.ok(audit)
    const details = audit.details as Record<string, unknown>
    assert.equal(
      details.conflictWithBookingId,
      delayedNext.id,
      'Conflict lookup must not ignore next booking simply because its start time passed.',
    )
  })

  test('staff role permissions: ordinary staff cannot cancel or mark no-show (403), while receptionist and manager can', async () => {
    const now = new Date()
    const booking = await createTestBooking({
      laneId: demoVenue.lanes[3].id,
      startAt: new Date(now.getTime() + 20 * 60_000),
      status: 'confirmed',
      paymentStatus: 'succeeded',
    })

    // Unauthenticated request receives 401
    const unauthRes = await api(
      `/api/staff/bookings/${booking.id}/cancel`,
      { method: 'POST' },
      '',
    )
    assert.equal(unauthRes.status, 401)
    assert.equal(errorCode(unauthRes), 'authentication_required')

    // Ordinary staff receives 403 on cancel (requires bookings.manage)
    const staffCancelRes = await api(
      `/api/staff/bookings/${booking.id}/cancel`,
      { method: 'POST' },
      staffCookie,
    )
    assert.equal(staffCancelRes.status, 403)
    assert.equal(errorCode(staffCancelRes), 'forbidden')

    // Ordinary staff receives 403 on no-show (requires bookings.manage)
    const staffNoShowRes = await api(
      `/api/staff/bookings/${booking.id}/no-show`,
      { method: 'POST' },
      staffCookie,
    )
    assert.equal(staffNoShowRes.status, 403)
    assert.equal(errorCode(staffNoShowRes), 'forbidden')

    // Receptionist CAN cancel booking
    const recCancelRes = await api(
      `/api/staff/bookings/${booking.id}/cancel`,
      {
        method: 'POST',
        ...jsonBody({ reason: 'Customer requested cancellation' }),
      },
      receptionistCookie,
    )
    assert.equal(recCancelRes.status, 200)
    assert.equal((recCancelRes.body as StaffBooking).status, 'cancelled')

    // Create a confirmed booking past 10-minute grace period to test no-show
    const lateBooking = await createTestBooking({
      laneId: demoVenue.lanes[3].id,
      startAt: new Date(now.getTime() - 15 * 60_000),
      playEndAt: new Date(now.getTime() + 15 * 60_000),
      blockEndAt: new Date(now.getTime() + 20 * 60_000),
      status: 'confirmed',
      paymentStatus: 'succeeded',
    })

    // Ordinary staff receives 403 on no-show even when grace period has passed
    const staffLateNoShowRes = await api(
      `/api/staff/bookings/${lateBooking.id}/no-show`,
      { method: 'POST' },
      staffCookie,
    )
    assert.equal(staffLateNoShowRes.status, 403)
    assert.equal(errorCode(staffLateNoShowRes), 'forbidden')

    // Manager CAN mark no-show
    const mgrNoShowRes = await api(
      `/api/staff/bookings/${lateBooking.id}/no-show`,
      { method: 'POST' },
      managerCookie,
    )
    assert.equal(mgrNoShowRes.status, 200)
    assert.equal((mgrNoShowRes.body as StaffBooking).status, 'no_show')

    // Ordinary staff retains access to check-in, start, complete, shoe issue, shoe return
    const staffFlowBooking = await createTestBooking({
      laneId: demoVenue.lanes[0].id,
      startAt: new Date(now.getTime() + 10 * 60_000),
      status: 'confirmed',
      shoeSize: demoVenue.shoeSizes[0].size,
      shoeQuantity: 1,
      shoeStatus: 'reserved',
      paymentStatus: 'succeeded',
    })

    const checkInRes = await api(
      `/api/staff/bookings/${staffFlowBooking.id}/check-in`,
      { method: 'POST' },
      staffCookie,
    )
    assert.equal(checkInRes.status, 200)

    const issueShoesRes = await api(
      `/api/staff/bookings/${staffFlowBooking.id}/shoes/issue`,
      { method: 'POST' },
      staffCookie,
    )
    assert.equal(issueShoesRes.status, 200)

    const startRes = await api(
      `/api/staff/bookings/${staffFlowBooking.id}/start`,
      { method: 'POST' },
      staffCookie,
    )
    assert.equal(startRes.status, 200)

    const returnShoesRes = await api(
      `/api/staff/bookings/${staffFlowBooking.id}/shoes/return`,
      { method: 'POST' },
      staffCookie,
    )
    assert.equal(returnShoesRes.status, 200)

    const completeSessionRes = await api(
      `/api/staff/bookings/${staffFlowBooking.id}/complete`,
      { method: 'POST' },
      staffCookie,
    )
    assert.equal(completeSessionRes.status, 200)
    assert.equal((completeSessionRes.body as StaffBooking).status, 'completed')
  })

  test('staff role permissions: booking listing actions reflect actor permissions', async () => {
    const now = new Date()
    await createTestBooking({
      laneId: demoVenue.lanes[1].id,
      startAt: new Date(now.getTime() + 15 * 60_000),
      status: 'confirmed',
      paymentStatus: 'succeeded',
    })

    // Staff booking list should report canCancel = false and canMarkNoShow = false
    const staffListRes = await api('/api/staff/bookings', {}, staffCookie)
    assert.equal(staffListRes.status, 200)
    const staffList = staffListRes.body as StaffBookingListResponse
    assert.ok(staffList.bookings.length > 0)
    for (const b of staffList.bookings) {
      assert.equal(
        b.actions.canCancel,
        false,
        'Staff must not have canCancel: true in actions',
      )
      assert.equal(
        b.actions.canMarkNoShow,
        false,
        'Staff must not have canMarkNoShow: true in actions',
      )
      if (b.status === 'confirmed' || b.status === 'checked_in') {
        assert.ok(b.actions.reasons?.cancel?.includes('permission'))
      }
    }

    // Manager booking list should report canCancel = true for eligible bookings
    const mgrListRes = await api('/api/staff/bookings', {}, managerCookie)
    assert.equal(mgrListRes.status, 200)
    const mgrList = mgrListRes.body as StaffBookingListResponse
    const confirmedBooking = mgrList.bookings.find((b) => b.status === 'confirmed')
    assert.ok(confirmedBooking)
    assert.equal(confirmedBooking.actions.canCancel, true)
  })
})
