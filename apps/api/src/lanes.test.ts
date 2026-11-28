import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  availabilityResponseSchema,
  demoVenue,
  generateBookingStartTimes,
  laneBlockingBookingStatuses,
  staffLaneBlockSchema,
  staffLaneListResponseSchema,
  staffLaneSchema,
  staffSessionResponseSchema,
  type ApiErrorResponse,
  type AvailabilityResponse,
  type BookingHoldRequest,
  type CreateLaneBlockRequest,
  type StaffSessionResponse,
} from '@bowlbox/shared'

import { createApp } from './app.js'
import { hashPassword } from './auth/password.js'
import { prisma } from './db/prisma.js'
import { addCalendarDays, getVenueToday } from './services/booking-schedule.js'
import { listStaffLanes } from './services/lanes.js'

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
const managerPassword = 'correct horse battery'
const managerEmail = `lane-manager-${randomUUID()}@example.com`
const testDate = addCalendarDays(getVenueToday(demoVenue), 1)
const startTimes = generateBookingStartTimes(testDate, demoVenue)
const firstStart = startTimes[0]
const secondStart = startTimes[1]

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
  password = managerPassword,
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

async function resetLaneData(): Promise<void> {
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
  await prisma.staffUser.deleteMany({
    where: {
      venueId: demoVenue.id,
      id: {
        not: managerId,
      },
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

function blockBody(
  overrides: Partial<CreateLaneBlockRequest> = {},
): CreateLaneBlockRequest {
  return {
    reason: 'cleaning',
    startAt: firstStart.startTime,
    endAt: firstStart.cleanupEndTime,
    note: 'Post-match cleanup',
    ...overrides,
  }
}

function makeHoldRequest(
  overrides: Partial<BookingHoldRequest> = {},
): BookingHoldRequest {
  return {
    venueId: demoVenue.id,
    laneId: demoVenue.lanes[0].id,
    date: testDate,
    startTime: firstStart.startTime,
    partySize: 2,
    customer: {
      firstName: 'Test',
      lastName: 'Bowler',
      email: 'test.bowler@example.com',
      phone: '+92 300 1234567',
    },
    shoeSelections: [{ size: '8', quantity: 2 }],
    ...overrides,
  }
}

async function postHold(body: BookingHoldRequest): Promise<ApiResult> {
  return api(
    '/api/bookings/holds',
    {
      method: 'POST',
      ...jsonBody(body),
    },
    '',
  )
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

async function postBlock(
  laneId: string,
  body: CreateLaneBlockRequest,
  options: ApiOptions = {},
): Promise<ApiResult> {
  return api(
    `/api/staff/lanes/${encodeURIComponent(laneId)}/blocks`,
    {
      method: 'POST',
      ...jsonBody(body),
    },
    managerCookie,
    options,
  )
}

async function endBlock(
  laneId: string,
  blockId: string,
): Promise<ApiResult> {
  return api(
    `/api/staff/lanes/${encodeURIComponent(laneId)}/blocks/${encodeURIComponent(blockId)}/end`,
    {
      method: 'POST',
    },
  )
}

async function patchLaneStatus(
  laneId: string,
  status: 'active' | 'inactive' | 'maintenance',
): Promise<ApiResult> {
  return api(
    `/api/staff/lanes/${encodeURIComponent(laneId)}/status`,
    {
      method: 'PATCH',
      ...jsonBody({ status }),
    },
  )
}

async function createBooking(input: {
  laneId: string
  status: (typeof laneBlockingBookingStatuses)[number] | 'completed'
  startAt: Date
  blockEndAt: Date
}) {
  const playEndAt = new Date(
    input.startAt.getTime() + demoVenue.playDurationMinutes * 60_000,
  )

  return prisma.booking.create({
    data: {
      venueId: demoVenue.id,
      laneId: input.laneId,
      firstName: 'Lane',
      lastName: 'Test',
      email: 'lane.test@example.com',
      phone: '+92 300 0000000',
      startAt: input.startAt,
      playEndAt,
      blockEndAt: input.blockEndAt,
      partySize: 2,
      status: input.status,
      holdExpiresAt:
        input.status === 'held'
          ? new Date(Date.now() + 10 * 60_000)
          : null,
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
}

async function createBlockRecord(input: {
  laneId: string
  reason: 'cleaning' | 'maintenance'
  startAt: Date
  endAt: Date
}) {
  return prisma.laneBlock.create({
    data: {
      venueId: demoVenue.id,
      laneId: input.laneId,
      reason: input.reason,
      startAt: input.startAt,
      endAt: input.endAt,
      createdByStaffId: managerId,
    },
  })
}

describe('lane management', { concurrency: false }, () => {
  before(async () => {
    const manager = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: managerEmail,
        displayName: 'Lane Manager',
        passwordHash: await hashPassword(managerPassword),
        role: 'manager',
      },
    })
    managerId = manager.id

    await new Promise<void>((resolve) => {
      server = createApp().listen(0, '127.0.0.1', () => {
        resolve()
      })
    })

    const address = server.address()

    assert.ok(address && typeof address !== 'string')
    baseUrl = `http://127.0.0.1:${address.port}`
    managerCookie = (await login(manager.email)).cookie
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

    await resetLaneData()
    await prisma.staffUser.delete({
      where: {
        id: managerId,
      },
    })
    await prisma.$disconnect()
  })

  beforeEach(async () => {
    await resetLaneData()
  })

  test('derives effective lane states with priority and boundary rules', async () => {
    const now = new Date('2026-11-20T12:00:00.000Z')
    const lane0 = demoVenue.lanes[0].id
    const lane1 = demoVenue.lanes[1].id
    const lane2 = demoVenue.lanes[2].id
    const lane3 = demoVenue.lanes[3].id

    await prisma.lane.update({
      where: { id: lane0 },
      data: { status: 'inactive' },
    })
    await createBlockRecord({
      laneId: lane0,
      reason: 'cleaning',
      startAt: new Date(now.getTime() - 5 * 60_000),
      endAt: new Date(now.getTime() + 30 * 60_000),
    })

    await createBlockRecord({
      laneId: lane1,
      reason: 'maintenance',
      startAt: new Date(now.getTime() - 5 * 60_000),
      endAt: new Date(now.getTime() + 30 * 60_000),
    })
    await createBooking({
      laneId: lane1,
      status: 'in_progress',
      startAt: new Date(now.getTime() - 10 * 60_000),
      blockEndAt: new Date(now.getTime() + 20 * 60_000),
    })

    await createBlockRecord({
      laneId: lane2,
      reason: 'cleaning',
      startAt: now,
      endAt: new Date(now.getTime() + 10 * 60_000),
    })
    await createBooking({
      laneId: lane2,
      status: 'in_progress',
      startAt: new Date(now.getTime() - 10 * 60_000),
      blockEndAt: new Date(now.getTime() + 20 * 60_000),
    })

    await createBooking({
      laneId: lane3,
      status: 'in_progress',
      startAt: new Date(now.getTime() - 10 * 60_000),
      blockEndAt: new Date(now.getTime() + 20 * 60_000),
    })

    const lanes = await listStaffLanes(demoVenue.id, now)
    const states = new Map(lanes.map((lane) => [lane.id, lane.effectiveState]))

    assert.equal(states.get(lane0), 'inactive')
    assert.equal(states.get(lane1), 'maintenance')
    assert.equal(states.get(lane2), 'cleaning')
    assert.equal(states.get(lane3), 'occupied')
    assert.equal(lanes.find((lane) => lane.id === lane2)?.activeBlock?.reason, 'cleaning')

    await prisma.lane.update({
      where: { id: lane0 },
      data: { status: 'active' },
    })
    await prisma.laneBlock.deleteMany({
      where: { laneId: lane0 },
    })
    await createBlockRecord({
      laneId: lane0,
      reason: 'cleaning',
      startAt: new Date(now.getTime() - 10 * 60_000),
      endAt: now,
    })

    const afterBoundary = await listStaffLanes(demoVenue.id, now)
    assert.equal(
      afterBoundary.find((lane) => lane.id === lane0)?.effectiveState,
      'available',
    )

    await createBooking({
      laneId: lane0,
      status: 'checked_in',
      startAt: new Date(now.getTime() + 5 * 60_000),
      blockEndAt: new Date(now.getTime() + 35 * 60_000),
    })

    const beforeStart = await listStaffLanes(demoVenue.id, now)
    assert.equal(
      beforeStart.find((lane) => lane.id === lane0)?.effectiveState,
      'available',
    )
  })

  test('creates, lists, ends, and audits lane blocks', async () => {
    const laneId = demoVenue.lanes[0].id
    const startAt = new Date(Date.now() - 5 * 60_000)
    const endAt = new Date(Date.now() + 30 * 60_000)
    const created = await postBlock(laneId, {
      reason: 'cleaning',
      startAt: startAt.toISOString(),
      endAt: endAt.toISOString(),
      note: 'Deep clean',
    })

    assert.equal(created.status, 201)
    const block = staffLaneBlockSchema.parse(created.body)
    assert.equal(block.reason, 'cleaning')
    assert.equal(block.note, 'Deep clean')
    assert.equal(block.createdByStaffId, managerId)

    const listed = await api('/api/staff/lanes')
    assert.equal(listed.status, 200)
    const list = staffLaneListResponseSchema.parse(listed.body)
    const lane = list.lanes.find((candidate) => candidate.id === laneId)
    assert.equal(lane?.effectiveState, 'cleaning')
    assert.equal(lane?.activeBlock?.id, block.id)

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: demoVenue.id,
          action: 'lane.block_created',
          entityId: block.id,
        },
      }),
      1,
    )

    const ended = await endBlock(laneId, block.id)
    assert.equal(ended.status, 200)
    const endedBlock = staffLaneBlockSchema.parse(ended.body)
    assert.ok(endedBlock.endedAt)
    assert.equal(endedBlock.endedByStaffId, managerId)

    const afterEnd = await api('/api/staff/lanes')
    const afterList = staffLaneListResponseSchema.parse(afterEnd.body)
    assert.equal(
      afterList.lanes.find((candidate) => candidate.id === laneId)
        ?.activeBlock,
      null,
    )
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: demoVenue.id,
          action: 'lane.block_ended',
          entityId: block.id,
        },
      }),
      1,
    )

    const repeated = await endBlock(laneId, block.id)
    assert.equal(repeated.status, 409)
    assert.equal(errorCode(repeated), 'lane_block_already_ended')
  })

  test('serializes concurrent block creation on the same lane', async () => {
    const laneId = demoVenue.lanes[0].id
    const [first, second] = await Promise.all([
      postBlock(laneId, blockBody()),
      postBlock(laneId, blockBody()),
    ])
    const statuses = [first.status, second.status].sort(
      (left, right) => left - right,
    )

    assert.deepEqual(statuses, [201, 409])
    const conflict = first.status === 409 ? first : second
    assert.equal(errorCode(conflict), 'lane_block_conflict')
    assert.equal(
      await prisma.laneBlock.count({
        where: {
          venueId: demoVenue.id,
          laneId,
        },
      }),
      1,
    )
  })

  test('serializes concurrent block ends and writes one audit event', async () => {
    const laneId = demoVenue.lanes[0].id
    const created = await postBlock(laneId, blockBody())
    const block = staffLaneBlockSchema.parse(created.body)

    const [first, second] = await Promise.all([
      endBlock(laneId, block.id),
      endBlock(laneId, block.id),
    ])
    const statuses = [first.status, second.status].sort(
      (left, right) => left - right,
    )

    assert.deepEqual(statuses, [200, 409])
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: demoVenue.id,
          action: 'lane.block_ended',
          entityId: block.id,
        },
      }),
      1,
    )
  })

  test('rejects overlapping blocks and blocking bookings', async () => {
    const laneId = demoVenue.lanes[0].id
    const created = await postBlock(laneId, blockBody())
    assert.equal(created.status, 201)

    const overlapping = await postBlock(
      laneId,
      blockBody({
        startAt: new Date(
          new Date(firstStart.startTime).getTime() + 5 * 60_000,
        ).toISOString(),
        endAt: new Date(
          new Date(firstStart.cleanupEndTime).getTime() + 5 * 60_000,
        ).toISOString(),
      }),
    )
    assert.equal(overlapping.status, 409)
    assert.equal(errorCode(overlapping), 'lane_block_conflict')

    const bookingLaneId = demoVenue.lanes[1].id
    await createBooking({
      laneId: bookingLaneId,
      status: 'confirmed',
      startAt: new Date(firstStart.startTime),
      blockEndAt: new Date(firstStart.cleanupEndTime),
    })

    const bookingConflict = await postBlock(bookingLaneId, blockBody())
    assert.equal(bookingConflict.status, 409)
    assert.equal(
      errorCode(bookingConflict),
      'lane_block_booking_conflict',
    )
  })

  test('validates lane block requests and enforces origin and permissions', async () => {
    const laneId = demoVenue.lanes[0].id
    const invalidRange = await postBlock(
      laneId,
      blockBody({
        startAt: firstStart.cleanupEndTime,
        endAt: firstStart.startTime,
      }),
    )
    assert.equal(invalidRange.status, 400)
    assert.equal(errorCode(invalidRange), 'invalid_request')

    const missingLane = await postBlock('lane-999', blockBody())
    assert.equal(missingLane.status, 404)
    assert.equal(errorCode(missingLane), 'lane_not_found')

    const missingOrigin = await postBlock(
      laneId,
      blockBody(),
      { origin: null },
    )
    assert.equal(missingOrigin.status, 403)
    assert.equal(errorCode(missingOrigin), 'origin_required')

    const staffUser = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: `lane-staff-${randomUUID()}@example.com`,
        displayName: 'Lane Staff',
        passwordHash: await hashPassword(managerPassword),
        role: 'staff',
      },
    })
    const staffLogin = await login(staffUser.email)
    const staffList = await api(
      '/api/staff/lanes',
      {},
      staffLogin.cookie,
    )
    assert.equal(staffList.status, 200)

    const forbiddenBlock = await api(
      `/api/staff/lanes/${demoVenue.lanes[0].id}/blocks`,
      {
        method: 'POST',
        ...jsonBody(blockBody()),
      },
      staffLogin.cookie,
    )
    assert.equal(forbiddenBlock.status, 403)
    assert.equal(errorCode(forbiddenBlock), 'forbidden')

    const receptionist = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: `lane-receptionist-${randomUUID()}@example.com`,
        displayName: 'Lane Receptionist',
        passwordHash: await hashPassword(managerPassword),
        role: 'receptionist',
      },
    })
    const receptionistLogin = await login(receptionist.email)
    const allowedList = await api(
      '/api/staff/lanes',
      {},
      receptionistLogin.cookie,
    )
    assert.equal(allowedList.status, 200)

    const forbiddenCreate = await api(
      `/api/staff/lanes/${demoVenue.lanes[0].id}/blocks`,
      {
        method: 'POST',
        ...jsonBody(blockBody()),
      },
      receptionistLogin.cookie,
    )
    assert.equal(forbiddenCreate.status, 403)
    assert.equal(errorCode(forbiddenCreate), 'forbidden')

    const forbiddenEnd = await api(
      `/api/staff/lanes/${demoVenue.lanes[0].id}/blocks/${randomUUID()}/end`,
      {
        method: 'POST',
      },
      receptionistLogin.cookie,
    )
    assert.equal(forbiddenEnd.status, 403)
    assert.equal(errorCode(forbiddenEnd), 'forbidden')

    const forbiddenStatus = await api(
      `/api/staff/lanes/${demoVenue.lanes[0].id}/status`,
      {
        method: 'PATCH',
        ...jsonBody({ status: 'maintenance' }),
      },
      receptionistLogin.cookie,
    )
    assert.equal(forbiddenStatus.status, 403)
    assert.equal(errorCode(forbiddenStatus), 'forbidden')

    const lane = await prisma.lane.findUniqueOrThrow({
      where: { id: demoVenue.lanes[0].id },
    })
    assert.equal(lane.status, 'active')
    assert.equal(
      await prisma.laneBlock.count({
        where: { laneId: demoVenue.lanes[0].id },
      }),
      0,
    )
  })

  test('changes lane status transactionally and audits the change', async () => {
    const laneId = demoVenue.lanes[0].id
    const changed = await patchLaneStatus(laneId, 'maintenance')

    assert.equal(changed.status, 200)
    const lane = staffLaneSchema.parse(changed.body)
    assert.equal(lane.status, 'maintenance')
    assert.equal(lane.effectiveState, 'maintenance')

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: demoVenue.id,
          action: 'lane.status_changed',
          entityId: laneId,
        },
      }),
      1,
    )

    const unchanged = await patchLaneStatus(laneId, 'maintenance')
    assert.equal(unchanged.status, 200)
    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: demoVenue.id,
          action: 'lane.status_changed',
          entityId: laneId,
        },
      }),
      1,
    )
  })

  test('rejects booking holds that overlap an active lane block', async () => {
    const laneId = demoVenue.lanes[0].id
    const created = await postBlock(laneId, blockBody())
    assert.equal(created.status, 201)

    const hold = await postHold(makeHoldRequest({ laneId }))
    assert.equal(hold.status, 409)
    assert.equal(errorCode(hold), 'lane_block_conflict')
    assert.equal(await prisma.booking.count(), 0)
  })

  test('serializes a concurrent hold and lane block on the same interval', async () => {
    const laneId = demoVenue.lanes[0].id
    const [hold, block] = await Promise.all([
      postHold(makeHoldRequest({ laneId })),
      postBlock(laneId, blockBody()),
    ])
    const statuses = [hold.status, block.status].sort(
      (left, right) => left - right,
    )

    assert.deepEqual(statuses, [201, 409])
    assert.equal(
      await prisma.booking.count({
        where: {
          venueId: demoVenue.id,
          laneId,
        },
      }) +
        (await prisma.laneBlock.count({
          where: {
            venueId: demoVenue.id,
            laneId,
          },
        })),
      1,
    )
  })

  test('removes blocked slots from public availability for the full interval', async () => {
    const laneId = demoVenue.lanes[0].id
    const created = await postBlock(laneId, blockBody())
    assert.equal(created.status, 201)

    const availability = await getAvailability(testDate)
    const firstSlot = availability.slots.find(
      (slot) =>
        slot.laneId === laneId &&
        new Date(slot.startTime).getTime() ===
          new Date(firstStart.startTime).getTime(),
    )
    const secondSlot = availability.slots.find(
      (slot) =>
        slot.laneId === laneId &&
        new Date(slot.startTime).getTime() ===
          new Date(secondStart.startTime).getTime(),
    )

    assert.equal(firstSlot?.available, false)
    assert.equal(secondSlot?.available, true)
  })
})
