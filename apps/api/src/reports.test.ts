import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  demoVenue,
  staffReportsResponseSchema,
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
let receptionistCookie = ''
let staffCookie = ''

const staffPassword = 'correct horse battery'
const managerEmail = `rep-mgr-${randomUUID()}@example.com`
const receptionistEmail = `rep-rec-${randomUUID()}@example.com`
const staffEmail = `rep-stf-${randomUUID()}@example.com`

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

describe('staff reports API', { concurrency: false }, () => {
  before(async () => {
    await resetData()

    await prisma.staffUser.deleteMany({
      where: {
        email: { in: [managerEmail, receptionistEmail, staffEmail] },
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
        email: receptionistEmail,
        displayName: 'Desk Receptionist',
        role: 'receptionist',
        passwordHash,
      },
    })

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

    const receptionistLogin = await login(receptionistEmail)
    receptionistCookie = receptionistLogin.cookie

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
        email: { in: [managerEmail, receptionistEmail, staffEmail] },
      },
    })
  })

  beforeEach(async () => {
    await resetData()
  })

  test('rejects unauthenticated requests with 401', async () => {
    const res = await api('/api/staff/reports?startDate=2026-11-01&endDate=2026-11-07', {}, '')
    assert.equal(res.status, 401)
    const err = res.body as ApiErrorResponse
    assert.equal(err.error.code, 'authentication_required')
  })

  test('rejects floor staff role lacking reports.view with 403', async () => {
    const res = await api(
      '/api/staff/reports?startDate=2026-11-01&endDate=2026-11-07',
      {},
      staffCookie,
    )
    assert.equal(res.status, 403)
    const err = res.body as ApiErrorResponse
    assert.equal(err.error.code, 'forbidden')
  })

  test('validates date parameters and rejects inverted range and oversized window', async () => {
    // Missing dates
    const resMissing = await api('/api/staff/reports', {}, managerCookie)
    assert.equal(resMissing.status, 400)

    // Inverted range
    const resInverted = await api(
      '/api/staff/reports?startDate=2026-11-10&endDate=2026-11-05',
      {},
      managerCookie,
    )
    assert.equal(resInverted.status, 400)
    const errInverted = resInverted.body as ApiErrorResponse
    assert.equal(errInverted.error.code, 'invalid_date_range')

    // Oversized window (> 90 days)
    const resOversized = await api(
      '/api/staff/reports?startDate=2026-01-01&endDate=2026-05-01',
      {},
      managerCookie,
    )
    assert.equal(resOversized.status, 400)
    const errOversized = resOversized.body as ApiErrorResponse
    assert.equal(errOversized.error.code, 'date_range_too_large')
  })

  test('allows receptionist and manager to fetch multi-dimensional reports', async () => {
    const startDate = '2026-11-10'
    const endDate = '2026-11-12'

    // Seed booking 1 on 2026-11-10 (completed, online, simulated payment 2500)
    const b1Start = zonedDateTimeToUtc('2026-11-10', 10 * 60, 'Asia/Karachi')
    const b1End = zonedDateTimeToUtc('2026-11-10', 10 * 60 + 30, 'Asia/Karachi')
    const b1Cleanup = zonedDateTimeToUtc('2026-11-10', 10 * 60 + 35, 'Asia/Karachi')

    const b1 = await prisma.booking.create({
      data: {
        venueId: demoVenue.id,
        laneId: 'lane-1',
        firstName: 'Alice',
        lastName: 'Report',
        email: 'alice@example.com',
        phone: '+923001234567',
        partySize: 3,
        startAt: b1Start,
        playEndAt: b1End,
        blockEndAt: b1Cleanup,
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
        bookingId: b1.id,
        status: 'succeeded',
        provider: 'simulated',
        providerReference: randomUUID(),
        amountMinor: 2500,
        currency: 'PKR',
        paidAt: b1Start,
      },
    })

    // Seed booking 2 on 2026-11-11 (completed, walk-in immediate, cash payment 3500, 2 pairs of shoes)
    const b2Start = zonedDateTimeToUtc('2026-11-11', 14 * 60, 'Asia/Karachi')
    const b2End = zonedDateTimeToUtc('2026-11-11', 14 * 60 + 30, 'Asia/Karachi')
    const b2Cleanup = zonedDateTimeToUtc('2026-11-11', 14 * 60 + 35, 'Asia/Karachi')

    const b2 = await prisma.booking.create({
      data: {
        venueId: demoVenue.id,
        laneId: 'lane-2',
        firstName: 'Bob',
        lastName: 'Walkin',
        partySize: 2,
        startAt: b2Start,
        playEndAt: b2End,
        blockEndAt: b2Cleanup,
        status: 'completed',
        source: 'walk_in',
        startMode: 'immediate',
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
        paidAt: b2Start,
      },
    })

    // Seed booking 3 on 2026-11-12 (cancelled, online, pending/cancelled payment)
    const b3Start = zonedDateTimeToUtc('2026-11-12', 16 * 60, 'Asia/Karachi')
    const b3End = zonedDateTimeToUtc('2026-11-12', 16 * 60 + 30, 'Asia/Karachi')
    const b3Cleanup = zonedDateTimeToUtc('2026-11-12', 16 * 60 + 35, 'Asia/Karachi')

    const b3 = await prisma.booking.create({
      data: {
        venueId: demoVenue.id,
        laneId: 'lane-3',
        firstName: 'Charlie',
        lastName: 'Cancelled',
        email: 'charlie@example.com',
        phone: '+923001234567',
        partySize: 4,
        startAt: b3Start,
        playEndAt: b3End,
        blockEndAt: b3Cleanup,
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
        bookingId: b3.id,
        status: 'cancelled',
        provider: 'simulated',
        providerReference: randomUUID(),
        amountMinor: 2500,
        currency: 'PKR',
      },
    })

    // Fetch reports as receptionist
    const res = await api(
      `/api/staff/reports?startDate=${startDate}&endDate=${endDate}`,
      {},
      receptionistCookie,
    )
    assert.equal(res.status, 200)

    const reports = staffReportsResponseSchema.parse(res.body)
    assert.equal(reports.dateRange.startDate, '2026-11-10')
    assert.equal(reports.dateRange.endDate, '2026-11-12')
    assert.equal(reports.dateRange.daysCount, 3)

    // Booking Report
    assert.equal(reports.bookingReport.totalBookings, 3)
    assert.equal(reports.bookingReport.onlineBookings, 2)
    assert.equal(reports.bookingReport.walkInBookings, 1)
    assert.equal(reports.bookingReport.byStatus.completed, 2)
    assert.equal(reports.bookingReport.byStatus.cancelled, 1)

    // Revenue Report
    assert.equal(reports.revenueReport.totalMinor, 6000)
    assert.equal(reports.revenueReport.cashMinor, 3500)
    assert.equal(reports.revenueReport.cashCount, 1)
    assert.equal(reports.revenueReport.onlineMinor, 2500)
    assert.equal(reports.revenueReport.onlineCount, 1)
    assert.equal(reports.revenueReport.totalCount, 2)

    // Operational Report & Utilization
    // 2 completed sessions = 2 * 30 = 60 played minutes
    assert.equal(reports.operationalReport.laneUtilization.utilizedMinutes, 60)
    assert.equal(reports.operationalReport.completedSessions, 2)
    assert.equal(reports.operationalReport.cancelledSessions, 1)
    assert.equal(reports.operationalReport.bowlersServed, 5) // 3 + 2
    assert.equal(reports.operationalReport.shoesRented, 2)

    // Intake channels
    assert.equal(reports.operationalReport.walkInVsScheduled.scheduledOnline, 2)
    assert.equal(reports.operationalReport.walkInVsScheduled.immediateWalkIn, 1)
    assert.equal(reports.operationalReport.walkInVsScheduled.scheduledWalkIn, 0)

    // Lane utilization: 4 lanes * 840 mins * 3 days = 10080 total capacity minutes
    // (60 / 10080) * 100 = 0.6%
    assert.equal(reports.operationalReport.laneUtilization.totalLaneCapacityMinutes, 10080)
    assert.equal(reports.operationalReport.laneUtilization.utilizedMinutes, 60)
    assert.equal(reports.operationalReport.laneUtilization.utilizationRatePercent, 0.6)
  })
})
