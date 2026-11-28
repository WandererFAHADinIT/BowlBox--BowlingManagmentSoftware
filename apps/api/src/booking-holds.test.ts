import assert from 'node:assert/strict'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  availabilityResponseSchema,
  bookingDetailsSchema,
  bookingHoldResponseSchema,
  demoVenue,
  generateBookingStartTimes,
  laneBlockingBookingStatuses,
  type ApiErrorResponse,
  type AvailabilityResponse,
  type BookingHoldRequest,
} from '@bowlbox/shared'

import { createApp } from './app.js'
import { prisma } from './db/prisma.js'
import { startHoldExpiryWorker } from './jobs/hold-expiry-worker.js'
import { addCalendarDays, getVenueToday } from './services/booking-schedule.js'
import {
  createBookingHold,
  InsufficientShoeInventoryError,
} from './services/bookings.js'
import { expireHeldBookings } from './services/hold-expiry.js'
import {
  findVenueById,
  toVenueSettings,
} from './services/venue.js'

interface ApiResult {
  status: number
  body: unknown
}

let server: Server
let baseUrl = ''

const testDate = addCalendarDays(getVenueToday(demoVenue), 1)
const startTimes = generateBookingStartTimes(testDate, demoVenue)
const firstStart = startTimes[0]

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
  const response = await fetch(`${baseUrl}/api/bookings/holds`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  return {
    status: response.status,
    body: await response.json(),
  }
}

async function getBooking(bookingId: string): Promise<ApiResult> {
  const response = await fetch(`${baseUrl}/api/bookings/${bookingId}`)

  return {
    status: response.status,
    body: await response.json(),
  }
}

async function getAvailability(date: string): Promise<AvailabilityResponse> {
  const response = await fetch(
    `${baseUrl}/api/availability?date=${encodeURIComponent(date)}`,
  )

  assert.equal(response.status, 200)
  return availabilityResponseSchema.parse(await response.json())
}

function errorBody(result: ApiResult): ApiErrorResponse {
  return result.body as ApiErrorResponse
}

async function resetDatabase(): Promise<void> {
  const venue = await prisma.venue.findUnique({
    where: {
      id: demoVenue.id,
    },
  })

  assert.ok(venue, 'The demo venue must be seeded before running API tests.')

  await prisma.booking.deleteMany({
    where: {
      venueId: demoVenue.id,
    },
  })

  await prisma.shoeReservation.deleteMany({
    where: {
      venueId: demoVenue.id,
    },
  })

  await prisma.venue.update({
    where: {
      id: demoVenue.id,
    },
    data: {
      lanePriceMinor: demoVenue.pricing.lanePerSessionMinor,
      shoeRentalPerPairMinor: demoVenue.pricing.shoeRentalPerPairMinor,
      holdDurationMinutes: demoVenue.holdDurationMinutes,
    },
  })

  await Promise.all(
    demoVenue.lanes.map((lane) =>
      prisma.lane.update({
        where: {
          id: lane.id,
        },
        data: {
          status: lane.status,
        },
      }),
    ),
  )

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

async function getInventory(size: string) {
  return prisma.shoeInventory.findUniqueOrThrow({
    where: {
      venueId_size: {
        venueId: demoVenue.id,
        size,
      },
    },
  })
}

async function waitFor(
  predicate: () => Promise<boolean>,
  timeoutMs = 2_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    if (await predicate()) {
      return
    }

    await new Promise((resolve) => setTimeout(resolve, 25))
  }

  throw new Error('Timed out waiting for the expected database state.')
}

describe('booking hold lifecycle', { concurrency: false }, () => {
  before(async () => {
    await new Promise<void>((resolve) => {
      server = createApp().listen(0, '127.0.0.1', () => {
        resolve()
      })
    })

    const address = server.address()

    assert.ok(address && typeof address !== 'string')
    baseUrl = `http://127.0.0.1:${address.port}`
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

    await resetDatabase()
    await prisma.$disconnect()
  })

  beforeEach(async () => {
    await resetDatabase()
  })

  test('creates a hold and reserves shoe inventory with server pricing', async () => {
    const result = await postHold(makeHoldRequest())
    const hold = bookingHoldResponseSchema.parse(result.body)

    assert.equal(result.status, 201)
    assert.equal(hold.status, 'held')
    assert.equal(hold.laneId, demoVenue.lanes[0].id)
    assert.equal(hold.priceBreakdown.laneTotalMinor, 250_000)
    assert.equal(hold.priceBreakdown.shoesTotalMinor, 60_000)
    assert.equal(hold.priceBreakdown.totalMinor, 310_000)

    const expiresInMs = new Date(hold.expiresAt).getTime() - Date.now()
    assert.ok(expiresInMs > 9 * 60_000)
    assert.ok(expiresInMs <= 10 * 60_000)

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
      include: {
        shoeReservations: true,
      },
    })

    assert.equal(booking.status, 'held')
    assert.equal(booking.shoeReservations.length, 1)
    assert.equal(booking.shoeReservations[0]?.status, 'reserved')

    const inventory = await getInventory('8')
    assert.equal(inventory.reservedQuantity, 2)
  })

  test('persists the exact start, play end, and cleanup instants', async () => {
    const created = await postHold(makeHoldRequest())
    const hold = bookingHoldResponseSchema.parse(created.body)
    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })

    assert.equal(
      booking.startAt.getTime(),
      new Date(firstStart.startTime).getTime(),
    )
    assert.equal(
      booking.playEndAt.getTime(),
      new Date(firstStart.endTime).getTime(),
    )
    assert.equal(
      booking.blockEndAt.getTime(),
      new Date(firstStart.cleanupEndTime).getTime(),
    )
    assert.equal(
      booking.playEndAt.getTime() - booking.startAt.getTime(),
      demoVenue.playDurationMinutes * 60_000,
    )
    assert.equal(
      booking.blockEndAt.getTime() - booking.playEndAt.getTime(),
      demoVenue.cleanupDurationMinutes * 60_000,
    )

    const details = bookingDetailsSchema.parse(
      (await getBooking(hold.holdId)).body,
    )

    assert.equal(
      new Date(details.startTime).getTime(),
      new Date(firstStart.startTime).getTime(),
    )
    assert.equal(
      new Date(details.endTime).getTime(),
      new Date(firstStart.endTime).getTime(),
    )
    assert.equal(
      new Date(details.cleanupEndTime).getTime(),
      new Date(firstStart.cleanupEndTime).getTime(),
    )
  })

  test('uses the database venue hold duration', async () => {
    await prisma.venue.update({
      where: {
        id: demoVenue.id,
      },
      data: {
        holdDurationMinutes: 2,
      },
    })

    const created = await postHold(makeHoldRequest())
    const hold = bookingHoldResponseSchema.parse(created.body)
    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })

    assert.ok(booking.holdExpiresAt)
    const expiresInMs = booking.holdExpiresAt.getTime() - Date.now()

    assert.ok(expiresInMs > 119_000)
    assert.ok(expiresInMs <= 2 * 60_000)
  })

  test('rolls back every shoe reservation when one size cannot be reserved', async () => {
    const venueRecord = await findVenueById(demoVenue.id)

    assert.ok(venueRecord)
    const venue = toVenueSettings(venueRecord)

    await prisma.shoeInventory.update({
      where: {
        venueId_size: {
          venueId: demoVenue.id,
          size: '13',
        },
      },
      data: {
        totalQuantity: 0,
        reservedQuantity: 0,
      },
    })

    const request = makeHoldRequest({
      shoeSelections: [
        { size: '8', quantity: 2 },
        { size: '13', quantity: 1 },
      ],
    })

    await assert.rejects(
      createBookingHold({
        request,
        venue,
        start: firstStart,
      }),
      InsufficientShoeInventoryError,
    )

    assert.equal(await prisma.booking.count(), 0)
    assert.equal(await prisma.shoeReservation.count(), 0)
    assert.equal((await getInventory('8')).reservedQuantity, 0)
    assert.equal((await getInventory('13')).reservedQuantity, 0)
  })

  test('rejects invalid dates, start times, and lanes', async () => {
    const invalidDate = await postHold(makeHoldRequest({ date: '2026-02-31' }))
    assert.equal(invalidDate.status, 400)
    assert.equal(errorBody(invalidDate).error.code, 'invalid_date')

    const invalidStart = await postHold(
      makeHoldRequest({
        startTime: new Date(
          new Date(firstStart.startTime).getTime() + 1_000,
        ).toISOString(),
      }),
    )
    assert.equal(invalidStart.status, 400)
    assert.equal(errorBody(invalidStart).error.code, 'invalid_start_time')

    const invalidLane = await postHold(makeHoldRequest({ laneId: 'lane-999' }))
    assert.equal(invalidLane.status, 400)
    assert.equal(errorBody(invalidLane).error.code, 'invalid_lane')

    assert.equal(await prisma.booking.count(), 0)
  })

  test('rejects unknown venues and duplicate shoe sizes', async () => {
    const unknownVenue = await postHold(
      makeHoldRequest({ venueId: 'missing-venue' }),
    )
    assert.equal(unknownVenue.status, 404)
    assert.equal(errorBody(unknownVenue).error.code, 'venue_not_found')

    const duplicateShoes = await postHold(
      makeHoldRequest({
        shoeSelections: [
          { size: '8', quantity: 1 },
          { size: '8', quantity: 1 },
        ],
      }),
    )
    assert.equal(duplicateShoes.status, 400)
    assert.equal(errorBody(duplicateShoes).error.code, 'duplicate_shoe_size')
  })

  test('rejects inactive lanes and party sizes above the venue maximum', async () => {
    await prisma.lane.update({
      where: {
        id: demoVenue.lanes[1].id,
      },
      data: {
        status: 'inactive',
      },
    })

    const inactiveLane = await postHold(
      makeHoldRequest({ laneId: demoVenue.lanes[1].id }),
    )
    assert.equal(inactiveLane.status, 409)
    assert.equal(errorBody(inactiveLane).error.code, 'lane_not_bookable')

    const tooManyBowlers = await postHold(
      makeHoldRequest({ partySize: demoVenue.maxBowlersPerLane + 1 }),
    )
    assert.equal(tooManyBowlers.status, 400)
    assert.equal(
      errorBody(tooManyBowlers).error.code,
      'party_size_exceeds_maximum',
    )
  })

  test('rejects requests that exceed available shoe inventory', async () => {
    const result = await postHold(
      makeHoldRequest({
        shoeSelections: [{ size: '13', quantity: 999 }],
      }),
    )

    assert.equal(result.status, 409)
    assert.equal(
      errorBody(result).error.code,
      'insufficient_shoe_inventory',
    )
    assert.equal(await prisma.booking.count(), 0)
    assert.equal((await getInventory('13')).reservedQuantity, 0)
  })

  test('allows only one concurrent hold for the same lane and start time', async () => {
    const [first, second] = await Promise.all([
      postHold(makeHoldRequest()),
      postHold(makeHoldRequest()),
    ])
    const statuses = [first.status, second.status].sort((left, right) => left - right)

    assert.deepEqual(statuses, [201, 409])

    const conflict = first.status === 409 ? first : second
    assert.equal(errorBody(conflict).error.code, 'lane_conflict')

    assert.equal(await prisma.booking.count(), 1)
    assert.equal((await getInventory('8')).reservedQuantity, 2)
  })

  test('allows only one concurrent hold to take the final shoe pairs', async () => {
    await prisma.shoeInventory.update({
      where: {
        venueId_size: {
          venueId: demoVenue.id,
          size: '13',
        },
      },
      data: {
        totalQuantity: 1,
        reservedQuantity: 0,
      },
    })

    const requests = [
      makeHoldRequest({
        laneId: demoVenue.lanes[0].id,
        partySize: 1,
        shoeSelections: [{ size: '13', quantity: 1 }],
      }),
      makeHoldRequest({
        laneId: demoVenue.lanes[1].id,
        partySize: 1,
        shoeSelections: [{ size: '13', quantity: 1 }],
      }),
    ]

    const [first, second] = await Promise.all(requests.map(postHold))
    const statuses = [first.status, second.status].sort((left, right) => left - right)

    assert.deepEqual(statuses, [201, 409])

    const conflict = first.status === 409 ? first : second
    assert.equal(
      errorBody(conflict).error.code,
      'insufficient_shoe_inventory',
    )

    assert.equal(await prisma.booking.count(), 1)
    assert.equal(await prisma.shoeReservation.count(), 1)
    assert.equal((await getInventory('13')).reservedQuantity, 1)
  })

  test('expires holds and releases shoes exactly once', async () => {
    const created = await postHold(makeHoldRequest())
    const hold = bookingHoldResponseSchema.parse(created.body)

    await prisma.booking.update({
      where: {
        id: hold.holdId,
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    const [firstRun, secondRun] = await Promise.all([
      expireHeldBookings(),
      expireHeldBookings(),
    ])

    assert.equal(firstRun + secondRun, 1)

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
      include: {
        shoeReservations: true,
      },
    })

    assert.equal(booking.status, 'expired')
    assert.equal(booking.shoeReservations[0]?.status, 'expired')
    assert.equal((await getInventory('8')).reservedQuantity, 0)

    assert.equal(await expireHeldBookings(), 0)
    assert.equal((await getInventory('8')).reservedQuantity, 0)
  })

  test('background worker expires overdue holds', async () => {
    const created = await postHold(makeHoldRequest())
    const hold = bookingHoldResponseSchema.parse(created.body)

    await prisma.booking.update({
      where: {
        id: hold.holdId,
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    const worker = startHoldExpiryWorker(25)

    try {
      await waitFor(async () => {
        const booking = await prisma.booking.findUniqueOrThrow({
          where: {
            id: hold.holdId,
          },
        })

        return booking.status === 'expired'
      })

      assert.equal((await getInventory('8')).reservedQuantity, 0)
    } finally {
      await worker.stop()
    }
  })

  test('releases an expired hold from availability without waiting for the worker', async () => {
    const laneId = demoVenue.lanes[0].id
    const slotFor = (availability: AvailabilityResponse) =>
      availability.slots.find(
        (slot) =>
          slot.laneId === laneId &&
          new Date(slot.startTime).getTime() ===
            new Date(firstStart.startTime).getTime(),
      )

    const beforeHold = slotFor(await getAvailability(testDate))
    assert.equal(beforeHold?.available, true)

    const created = await postHold(makeHoldRequest({ laneId }))
    const hold = bookingHoldResponseSchema.parse(created.body)
    assert.equal(hold.status, 'held')

    const duringHold = slotFor(await getAvailability(testDate))
    assert.equal(duringHold?.available, false)

    await prisma.booking.update({
      where: {
        id: hold.holdId,
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    const afterExpiry = slotFor(await getAvailability(testDate))
    assert.equal(afterExpiry?.available, true)
    assert.equal((await getInventory('8')).reservedQuantity, 0)
  })

  test('availability respects every blocking and terminal booking status', async () => {
    const laneId = demoVenue.lanes[0].id
    const created = await postHold(makeHoldRequest({ laneId }))
    const hold = bookingHoldResponseSchema.parse(created.body)
    const slotFor = (availability: AvailabilityResponse) =>
      availability.slots.find(
        (slot) =>
          slot.laneId === laneId &&
          new Date(slot.startTime).getTime() ===
            new Date(firstStart.startTime).getTime(),
      )

    for (const status of laneBlockingBookingStatuses) {
      await prisma.booking.update({
        where: {
          id: hold.holdId,
        },
        data: {
          status,
          holdExpiresAt:
            status === 'held'
              ? new Date(Date.now() + 10 * 60_000)
              : null,
        },
      })

      const slot = slotFor(await getAvailability(testDate))
      assert.equal(slot?.available, false, `${status} should block the lane`)
    }

    for (const status of [
      'completed',
      'cancelled',
      'expired',
      'no_show',
    ] as const) {
      await prisma.booking.update({
        where: {
          id: hold.holdId,
        },
        data: {
          status,
        },
      })

      const slot = slotFor(await getAvailability(testDate))
      assert.equal(
        slot?.available,
        true,
        `${status} should not block the lane`,
      )
    }
  })

  test('lazily expires an old hold when a replacement hold is requested', async () => {
    const created = await postHold(makeHoldRequest())
    const hold = bookingHoldResponseSchema.parse(created.body)

    await prisma.booking.update({
      where: {
        id: hold.holdId,
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    const replacement = await postHold(makeHoldRequest())

    assert.equal(replacement.status, 201)
    assert.equal(await prisma.booking.count(), 2)
    assert.equal(
      await prisma.booking.count({
        where: {
          status: 'expired',
        },
      }),
      1,
    )
  })

  test('returns booking details and consistent missing-id responses', async () => {
    const created = await postHold(makeHoldRequest())
    const hold = bookingHoldResponseSchema.parse(created.body)
    const result = await getBooking(hold.holdId)
    const booking = bookingDetailsSchema.parse(result.body)

    assert.equal(result.status, 200)
    assert.equal(booking.bookingId, hold.holdId)
    assert.equal(booking.status, 'held')
    assert.equal(booking.customer.email, 'test.bowler@example.com')
    assert.equal(booking.shoeSelections[0]?.size, '8')
    assert.equal(booking.priceBreakdown.totalMinor, 310_000)
    assert.ok(booking.holdExpiresAt)

    const missing = await getBooking(crypto.randomUUID())
    assert.equal(missing.status, 404)
    assert.equal(errorBody(missing).error.code, 'booking_not_found')

    const invalid = await getBooking('not-a-uuid')
    assert.equal(invalid.status, 400)
    assert.equal(errorBody(invalid).error.code, 'invalid_booking_id')
  })

  test('lazily expires a hold during lookup', async () => {
    const created = await postHold(makeHoldRequest())
    const hold = bookingHoldResponseSchema.parse(created.body)

    await prisma.booking.update({
      where: {
        id: hold.holdId,
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    const result = await getBooking(hold.holdId)
    const booking = bookingDetailsSchema.parse(result.body)

    assert.equal(result.status, 200)
    assert.equal(booking.status, 'expired')
    assert.equal((await getInventory('8')).reservedQuantity, 0)
  })
})
