import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  demoVenue,
  staffDashboardOverviewSchema,
  staffSessionResponseSchema,
  zonedDateTimeToUtc,
  type ApiErrorResponse,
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

let server: Server
let baseUrl = ''
let managerCookie = ''
let managerId = ''
let staffCookie = ''

const staffPassword = 'correct horse battery'
const managerEmail = `dash-mgr-${randomUUID()}@example.com`
const staffEmail = `dash-stf-${randomUUID()}@example.com`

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
): Promise<ApiResult> {
  const headers = new Headers(init.headers)
  const method = (init.method ?? 'GET').toUpperCase()

  if (cookie) {
    headers.set('cookie', cookie)
  }

  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    !headers.has('origin')
  ) {
    headers.set('origin', 'http://localhost:5173')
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
}

describe('staff dashboard API', { concurrency: false }, () => {
  before(async () => {
    await resetData()

    await prisma.staffUser.deleteMany({
      where: {
        email: { in: [managerEmail, staffEmail] },
      },
    })

    const passwordHash = await hashPassword(staffPassword)

    const manager = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: managerEmail,
        displayName: 'Duty Manager',
        role: 'manager',
        passwordHash,
      },
    })
    managerId = manager.id

    await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: staffEmail,
        displayName: 'Floor Staff',
        role: 'staff',
        passwordHash,
      },
    })

    await new Promise<void>((resolve) => {
      server = createApp().listen(0, '127.0.0.1', () => {
        resolve()
      })
    })

    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    baseUrl = `http://127.0.0.1:${address.port}`

    const managerLogin = await login(managerEmail)
    managerCookie = managerLogin.cookie

    const staffLogin = await login(staffEmail)
    staffCookie = staffLogin.cookie
  })

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err)
        else resolve()
      })
    })

    await resetData()
    await prisma.staffUser.deleteMany({
      where: {
        email: { in: [managerEmail, staffEmail] },
      },
    })
  })

  beforeEach(async () => {
    await resetData()
  })

  test('rejects unauthenticated requests with 401', async () => {
    const res = await api('/api/staff/dashboard', {}, '')
    assert.equal(res.status, 401)
    const err = res.body as ApiErrorResponse
    assert.equal(err.error.code, 'authentication_required')
  })

  test('returns empty operational overview when there are no bookings today', async () => {
    const res = await api('/api/staff/dashboard', {}, managerCookie)
    assert.equal(res.status, 200)

    const overview = staffDashboardOverviewSchema.parse(res.body)
    assert.equal(overview.venueId, demoVenue.id)
    assert.equal(overview.timezone, 'Asia/Karachi')
    assert.equal(overview.bookings.total, 0)
    assert.equal(overview.bookings.online, 0)
    assert.equal(overview.bookings.walkIn, 0)
    assert.equal(overview.bookings.confirmed, 0)
    assert.equal(overview.bookings.completed, 0)

    assert.ok(overview.revenue)
    assert.equal(overview.revenue.totalMinor, 0)
    assert.equal(overview.revenue.cashMinor, 0)
    assert.equal(overview.revenue.onlineMinor, 0)
    assert.equal(overview.revenue.totalCount, 0)

    assert.equal(overview.lanes.length, demoVenue.lanes.length)
  })

  test('omits revenue summary for staff role lacking financial permissions', async () => {
    const res = await api('/api/staff/dashboard', {}, staffCookie)
    assert.equal(res.status, 200)

    const overview = staffDashboardOverviewSchema.parse(res.body)
    assert.equal(overview.revenue, null, 'Floor staff must not see revenue overview')
    assert.equal(overview.bookings.total, 0)
    assert.equal(overview.lanes.length, demoVenue.lanes.length)
  })

  test('aggregates today bookings, lane states, and realizes cash vs online revenue', async () => {
    // Current date in Asia/Karachi
    const now = new Date()
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Karachi',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    })
    const todayDate = formatter.format(now)

    // Slot 1: Today 10:00 - 10:30 (Online Booking, Paid Online)
    const todaySlot1Start = zonedDateTimeToUtc(todayDate, 10 * 60, 'Asia/Karachi')
    const todaySlot1End = zonedDateTimeToUtc(todayDate, 10 * 60 + 30, 'Asia/Karachi')
    const todaySlot1Cleanup = zonedDateTimeToUtc(todayDate, 10 * 60 + 35, 'Asia/Karachi')

    const b1 = await prisma.booking.create({
      data: {
        venueId: demoVenue.id,
        laneId: 'lane-1',
        firstName: 'Alice',
        lastName: 'Online',
        email: 'alice@example.com',
        phone: '+923001234567',
        partySize: 2,
        startAt: todaySlot1Start,
        playEndAt: todaySlot1End,
        blockEndAt: todaySlot1Cleanup,
        status: 'confirmed',
        source: 'online',
        startMode: 'scheduled',
        snapshotCurrency: 'PKR',
        snapshotLanePriceMinor: 2500,
        snapshotLaneSubtotalMinor: 2500,
        snapshotShoeRentalUnitPriceMinor: 500,
        snapshotShoeRentalQuantity: 0,
        snapshotShoeRentalSubtotalMinor: 0,
        snapshotTotalMinor: 2500,
      },
    })

    await prisma.payment.create({
      data: {
        bookingId: b1.id,
        status: 'succeeded',
        provider: 'simulated',
        providerReference: randomUUID(),
        amountMinor: 2500,
        currency: 'PKR',
        paidAt: new Date(),
      },
    })

    // Slot 2: Today 11:00 - 11:30 (Walk-in Booking, Paid Cash)
    const todaySlot2Start = zonedDateTimeToUtc(todayDate, 11 * 60, 'Asia/Karachi')
    const todaySlot2End = zonedDateTimeToUtc(todayDate, 11 * 60 + 30, 'Asia/Karachi')
    const todaySlot2Cleanup = zonedDateTimeToUtc(todayDate, 11 * 60 + 35, 'Asia/Karachi')

    const b2 = await prisma.booking.create({
      data: {
        venueId: demoVenue.id,
        laneId: 'lane-2',
        firstName: 'Bob',
        lastName: 'Walkin',
        partySize: 4,
        startAt: todaySlot2Start,
        playEndAt: todaySlot2End,
        blockEndAt: todaySlot2Cleanup,
        status: 'completed',
        source: 'walk_in',
        startMode: 'scheduled',
        createdByStaffId: managerId,
        snapshotCurrency: 'PKR',
        snapshotLanePriceMinor: 2500,
        snapshotLaneSubtotalMinor: 2500,
        snapshotShoeRentalUnitPriceMinor: 500,
        snapshotShoeRentalQuantity: 2,
        snapshotShoeRentalSubtotalMinor: 1000,
        snapshotTotalMinor: 3500,
      },
    })

    await prisma.payment.create({
      data: {
        bookingId: b2.id,
        status: 'succeeded',
        provider: 'cash',
        providerReference: randomUUID(),
        amountMinor: 3500,
        currency: 'PKR',
        paidAt: new Date(),
      },
    })

    // Slot 3: Yesterday booking (must be excluded from today's counts)
    const yesterdayDate = new Date(now.getTime() - 24 * 3600 * 1000)
    const yestDateStr = formatter.format(yesterdayDate)
    const yestStart = zonedDateTimeToUtc(yestDateStr, 12 * 60, 'Asia/Karachi')
    const yestEnd = zonedDateTimeToUtc(yestDateStr, 12 * 60 + 30, 'Asia/Karachi')
    const yestCleanup = zonedDateTimeToUtc(yestDateStr, 12 * 60 + 35, 'Asia/Karachi')

    const b3 = await prisma.booking.create({
      data: {
        venueId: demoVenue.id,
        laneId: 'lane-1',
        firstName: 'Past',
        lastName: 'Bowler',
        email: 'past@example.com',
        phone: '+923001234567',
        partySize: 2,
        startAt: yestStart,
        playEndAt: yestEnd,
        blockEndAt: yestCleanup,
        status: 'completed',
        source: 'online',
        startMode: 'scheduled',
        snapshotCurrency: 'PKR',
        snapshotLanePriceMinor: 2500,
        snapshotLaneSubtotalMinor: 2500,
        snapshotShoeRentalUnitPriceMinor: 500,
        snapshotShoeRentalQuantity: 0,
        snapshotShoeRentalSubtotalMinor: 0,
        snapshotTotalMinor: 2500,
      },
    })

    await prisma.payment.create({
      data: {
        bookingId: b3.id,
        status: 'succeeded',
        provider: 'simulated',
        providerReference: randomUUID(),
        amountMinor: 2500,
        currency: 'PKR',
        paidAt: yestStart,
      },
    })

    // Slot 4: Today booking with cancelled payment (must NOT be counted in revenue)
    const todaySlot3Start = zonedDateTimeToUtc(todayDate, 14 * 60, 'Asia/Karachi')
    const todaySlot3End = zonedDateTimeToUtc(todayDate, 14 * 60 + 30, 'Asia/Karachi')
    const todaySlot3Cleanup = zonedDateTimeToUtc(todayDate, 14 * 60 + 35, 'Asia/Karachi')

    const b4 = await prisma.booking.create({
      data: {
        venueId: demoVenue.id,
        laneId: 'lane-3',
        firstName: 'Cancelled',
        lastName: 'Guest',
        email: 'cancelled@example.com',
        phone: '+923001234567',
        partySize: 1,
        startAt: todaySlot3Start,
        playEndAt: todaySlot3End,
        blockEndAt: todaySlot3Cleanup,
        status: 'cancelled',
        source: 'online',
        startMode: 'scheduled',
        snapshotCurrency: 'PKR',
        snapshotLanePriceMinor: 2500,
        snapshotLaneSubtotalMinor: 2500,
        snapshotShoeRentalUnitPriceMinor: 500,
        snapshotShoeRentalQuantity: 0,
        snapshotShoeRentalSubtotalMinor: 0,
        snapshotTotalMinor: 2500,
      },
    })

    await prisma.payment.create({
      data: {
        bookingId: b4.id,
        status: 'cancelled',
        provider: 'simulated',
        providerReference: randomUUID(),
        amountMinor: 2500,
        currency: 'PKR',
      },
    })

    const res = await api('/api/staff/dashboard', {}, managerCookie)
    assert.equal(res.status, 200)

    const overview = staffDashboardOverviewSchema.parse(res.body)
    assert.equal(overview.date, todayDate)
    assert.equal(overview.timezone, 'Asia/Karachi')

    // Today bookings: b1 (confirmed), b2 (completed), b4 (cancelled). Total = 3.
    assert.equal(overview.bookings.total, 3)
    assert.equal(overview.bookings.online, 2) // b1, b4
    assert.equal(overview.bookings.walkIn, 1) // b2
    assert.equal(overview.bookings.confirmed, 1) // b1
    assert.equal(overview.bookings.completed, 1) // b2
    assert.equal(overview.bookings.cancelled, 1) // b4
    assert.equal(overview.bookings.checkedIn, 0)
    assert.equal(overview.bookings.inProgress, 0)
    assert.equal(overview.bookings.noShow, 0)

    // Revenue: only b1 (2500 online) and b2 (3500 cash) succeeded. Total = 6000.
    assert.ok(overview.revenue)
    assert.equal(overview.revenue.totalMinor, 6000)
    assert.equal(overview.revenue.cashMinor, 3500)
    assert.equal(overview.revenue.cashCount, 1)
    assert.equal(overview.revenue.onlineMinor, 2500)
    assert.equal(overview.revenue.onlineCount, 1)
    assert.equal(overview.revenue.totalCount, 2)
  })
})
