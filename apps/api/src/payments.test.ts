import assert from 'node:assert/strict'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { Prisma } from '@prisma/client'
import {
  bookingDetailsSchema,
  bookingHoldResponseSchema,
  checkoutResponseSchema,
  demoVenue,
  generateBookingStartTimes,
  paymentCompletionResponseSchema,
  paymentDetailsSchema,
  type ApiErrorResponse,
  type BookingHoldRequest,
  type BookingHoldResponse,
  type CheckoutResponse,
  type PaymentCompletionResponse,
  type PaymentDetails,
  type SimulatedPaymentOutcome,
} from '@bowlbox/shared'

import { createApp } from './app.js'
import { prisma } from './db/prisma.js'
import { addCalendarDays, getVenueToday } from './services/booking-schedule.js'
import { expireHeldBookings } from './services/hold-expiry.js'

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
      firstName: 'Payment',
      lastName: 'Tester',
      email: 'payment.tester@example.com',
      phone: '+92 300 1234567',
    },
    shoeSelections: [{ size: '8', quantity: 2 }],
    ...overrides,
  }
}

async function request(
  path: string,
  init?: RequestInit,
): Promise<ApiResult> {
  const response = await fetch(`${baseUrl}${path}`, init)

  return {
    status: response.status,
    body: await response.json(),
  }
}

async function postHold(body: BookingHoldRequest): Promise<ApiResult> {
  return request('/api/bookings/holds', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  })
}

async function createHold(
  overrides: Partial<BookingHoldRequest> = {},
): Promise<BookingHoldResponse> {
  const result = await postHold(makeHoldRequest(overrides))

  assert.equal(result.status, 201)
  return bookingHoldResponseSchema.parse(result.body)
}

async function postCheckout(bookingId: string): Promise<ApiResult> {
  return request(`/api/bookings/${bookingId}/checkout`, {
    method: 'POST',
  })
}

async function checkout(bookingId: string): Promise<CheckoutResponse> {
  const result = await postCheckout(bookingId)

  assert.equal(result.status, 201)
  return checkoutResponseSchema.parse(result.body)
}

async function simulatePayment(
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
): Promise<ApiResult> {
  return request(`/api/payments/${paymentId}/simulate`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify({ outcome }),
  })
}

async function completePayment(
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
): Promise<PaymentCompletionResponse> {
  const result = await simulatePayment(paymentId, outcome)

  assert.equal(result.status, 200)
  return paymentCompletionResponseSchema.parse(result.body)
}

async function getPayment(paymentId: string): Promise<ApiResult> {
  return request(`/api/payments/${paymentId}`)
}

async function getBooking(bookingId: string): Promise<ApiResult> {
  return request(`/api/bookings/${bookingId}`)
}

function errorBody(result: ApiResult): ApiErrorResponse {
  return result.body as ApiErrorResponse
}

async function waitForRowLockWaiters(
  tableName: 'bookings' | 'payments',
  minimum: number,
): Promise<void> {
  const deadline = Date.now() + 5_000

  while (Date.now() < deadline) {
    const rows = await prisma.$queryRawUnsafe<Array<{ count: number }>>(
      `SELECT count(*)::int AS count
       FROM pg_stat_activity
       WHERE wait_event_type = 'Lock'
         AND query ILIKE '%' || $1 || '%'`,
      tableName,
    )

    if ((rows[0]?.count ?? 0) >= minimum) {
      return
    }

    await delay(10)
  }

  throw new Error(
    `Timed out waiting for ${minimum} ${tableName} row lock waiter(s).`,
  )
}

async function holdBookingRowLock(bookingId: string) {
  let releaseSignal: () => void = () => {}
  const released = new Promise<void>((resolve) => {
    releaseSignal = resolve
  })
  let exposeTransaction: (transaction: Prisma.TransactionClient) => void =
    () => {}
  const transactionReady = new Promise<Prisma.TransactionClient>((resolve) => {
    exposeTransaction = resolve
  })

  const transactionComplete = prisma.$transaction(
    async (transaction) => {
      await transaction.$queryRaw`
        SELECT "id"
        FROM "bookings"
        WHERE "id" = ${bookingId}::uuid
        FOR UPDATE
      `
      exposeTransaction(transaction)
      await released
    },
    {
      maxWait: 5_000,
      timeout: 30_000,
    },
  )

  const transaction = await transactionReady
  let isReleased = false

  return {
    transaction,
    async release() {
      if (!isReleased) {
        isReleased = true
        releaseSignal()
      }

      await transactionComplete
    },
  }
}

async function resetDatabase(): Promise<void> {
  const venue = await prisma.venue.findUnique({
    where: {
      id: demoVenue.id,
    },
  })

  assert.ok(venue, 'The demo venue must be seeded before running API tests.')

  await prisma.payment.deleteMany({
    where: {
      booking: {
        venueId: demoVenue.id,
      },
    },
  })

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
      currency: demoVenue.currency,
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

describe('payment checkout lifecycle', { concurrency: false }, () => {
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

  test('stores an immutable price snapshot when a hold is created', async () => {
    const firstHold = await createHold()
    const firstBooking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: firstHold.holdId,
      },
    })

    assert.equal(firstBooking.snapshotCurrency, 'PKR')
    assert.equal(firstBooking.snapshotLanePriceMinor, 250_000)
    assert.equal(firstBooking.snapshotLaneSubtotalMinor, 250_000)
    assert.equal(firstBooking.snapshotShoeRentalUnitPriceMinor, 30_000)
    assert.equal(firstBooking.snapshotShoeRentalQuantity, 2)
    assert.equal(firstBooking.snapshotShoeRentalSubtotalMinor, 60_000)
    assert.equal(firstBooking.snapshotTotalMinor, 310_000)

    await prisma.venue.update({
      where: {
        id: demoVenue.id,
      },
      data: {
        lanePriceMinor: 350_000,
        shoeRentalPerPairMinor: 35_000,
      },
    })

    const firstDetails = bookingDetailsSchema.parse(
      (await getBooking(firstHold.holdId)).body,
    )
    assert.equal(firstDetails.priceBreakdown.laneTotalMinor, 250_000)
    assert.equal(firstDetails.priceBreakdown.shoesTotalMinor, 60_000)
    assert.equal(firstDetails.priceBreakdown.totalMinor, 310_000)

    const secondHold = await createHold({
      laneId: demoVenue.lanes[1].id,
    })
    const secondDetails = bookingDetailsSchema.parse(
      (await getBooking(secondHold.holdId)).body,
    )

    assert.equal(secondDetails.priceBreakdown.totalMinor, 420_000)
  })

  test('checkout creates a pending payment from the stored snapshot', async () => {
    const hold = await createHold()

    await prisma.venue.update({
      where: {
        id: demoVenue.id,
      },
      data: {
        lanePriceMinor: 400_000,
        shoeRentalPerPairMinor: 50_000,
      },
    })

    const checkoutResponse = await checkout(hold.holdId)

    assert.equal(checkoutResponse.bookingId, hold.holdId)
    assert.equal(checkoutResponse.bookingStatus, 'held')
    assert.equal(checkoutResponse.payment.status, 'pending')
    assert.equal(checkoutResponse.payment.amountMinor, 310_000)
    assert.equal(checkoutResponse.payment.currency, 'PKR')
    assert.equal(checkoutResponse.payment.paidAt, null)
    assert.equal(checkoutResponse.payment.failureReason, null)
    assert.deepEqual(checkoutResponse.nextAction, {
      type: 'simulate_payment',
      paymentId: checkoutResponse.payment.paymentId,
    })

    const payment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: checkoutResponse.payment.paymentId,
      },
    })

    assert.equal(payment.amountMinor, 310_000)
    assert.equal(payment.currency, 'PKR')
    assert.equal(payment.status, 'pending')
    assert.equal(payment.provider, 'simulated')
  })

  test('concurrent checkout requests reuse one pending payment', async () => {
    const hold = await createHold()
    const results = await Promise.all(
      Array.from({ length: 5 }, () => postCheckout(hold.holdId)),
    )

    for (const result of results) {
      assert.equal(result.status, 201)
    }

    const responses = results.map((result) =>
      checkoutResponseSchema.parse(result.body),
    )
    const paymentIds = new Set(
      responses.map((response) => response.payment.paymentId),
    )

    assert.equal(paymentIds.size, 1)
    assert.equal(await prisma.payment.count(), 1)
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
          status: 'pending',
        },
      }),
      1,
    )
  })

  test('successful payment confirms the booking without changing shoe reservations', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)
    const completion = await completePayment(
      checkoutResponse.payment.paymentId,
      'succeed',
    )

    assert.equal(completion.bookingStatus, 'confirmed')
    assert.equal(completion.payment.status, 'succeeded')
    assert.ok(completion.payment.paidAt)
    assert.equal(completion.payment.failureReason, null)

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
      include: {
        shoeReservations: true,
      },
    })

    assert.equal(booking.status, 'confirmed')
    assert.equal(booking.shoeReservations[0]?.status, 'reserved')
    assert.equal((await getInventory('8')).reservedQuantity, 2)

    const details = bookingDetailsSchema.parse(
      (await getBooking(hold.holdId)).body,
    )
    assert.equal(details.status, 'confirmed')
    assert.equal(details.priceBreakdown.totalMinor, 310_000)
  })

  test('repeated successful completion is idempotent', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)
    const first = await completePayment(
      checkoutResponse.payment.paymentId,
      'succeed',
    )
    const second = await completePayment(
      checkoutResponse.payment.paymentId,
      'succeed',
    )

    assert.equal(first.payment.paidAt, second.payment.paidAt)
    assert.equal(second.payment.status, 'succeeded')

    const unchanged = await completePayment(
      checkoutResponse.payment.paymentId,
      'fail',
    )
    assert.equal(unchanged.payment.status, 'succeeded')
    assert.equal(unchanged.payment.paidAt, first.payment.paidAt)

    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
          status: 'succeeded',
        },
      }),
      1,
    )

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })
    assert.equal(booking.status, 'confirmed')
  })

  test('concurrent successful completions confirm the booking once', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)
    const results = await Promise.all([
      simulatePayment(checkoutResponse.payment.paymentId, 'succeed'),
      simulatePayment(checkoutResponse.payment.paymentId, 'succeed'),
    ])

    for (const result of results) {
      assert.equal(result.status, 200)
      const completion = paymentCompletionResponseSchema.parse(result.body)
      assert.equal(completion.payment.status, 'succeeded')
      assert.equal(completion.bookingStatus, 'confirmed')
    }

    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
          status: 'succeeded',
        },
      }),
      1,
    )

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })
    assert.equal(booking.status, 'confirmed')
  })

  test('concurrent success and failure cannot confirm a failed payment', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)
    const paymentId = checkoutResponse.payment.paymentId
    const bookingLock = await holdBookingRowLock(hold.holdId)

    try {
      const successRequest = simulatePayment(paymentId, 'succeed')
      await waitForRowLockWaiters('bookings', 1)

      const failure = await simulatePayment(paymentId, 'fail')
      assert.equal(failure.status, 200)

      await bookingLock.release()

      const success = await successRequest
      assert.equal(success.status, 409)
      assert.equal(errorBody(success).error.code, 'payment_already_final')
    } finally {
      await bookingLock.release()
    }

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })
    const payment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: paymentId,
      },
    })

    assert.equal(booking.status, 'held')
    assert.equal(payment.status, 'failed')
    assert.equal(payment.paidAt, null)
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
          status: 'succeeded',
        },
      }),
      0,
    )
    assert.equal((await getInventory('8')).reservedQuantity, 2)
  })

  test('concurrent success and cancellation cannot confirm a cancelled payment', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)
    const paymentId = checkoutResponse.payment.paymentId
    const bookingLock = await holdBookingRowLock(hold.holdId)

    try {
      const successRequest = simulatePayment(paymentId, 'succeed')
      await waitForRowLockWaiters('bookings', 1)

      const cancellation = await simulatePayment(paymentId, 'cancel')
      assert.equal(cancellation.status, 200)

      await bookingLock.release()

      const success = await successRequest
      assert.equal(success.status, 409)
      assert.equal(errorBody(success).error.code, 'payment_already_final')
    } finally {
      await bookingLock.release()
    }

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })
    const payment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: paymentId,
      },
    })

    assert.equal(booking.status, 'held')
    assert.equal(payment.status, 'cancelled')
    assert.equal(payment.paidAt, null)
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
          status: 'succeeded',
        },
      }),
      0,
    )
    assert.equal((await getInventory('8')).reservedQuantity, 2)
  })

  test('concurrent success and hold expiry never produce an expired paid booking', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)
    const paymentId = checkoutResponse.payment.paymentId
    const bookingLock = await holdBookingRowLock(hold.holdId)

    try {
      const successRequest = simulatePayment(paymentId, 'succeed')
      await waitForRowLockWaiters('bookings', 1)

      await bookingLock.transaction.booking.update({
        where: {
          id: hold.holdId,
        },
        data: {
          holdExpiresAt: new Date(Date.now() - 1_000),
        },
      })

      await bookingLock.release()

      const success = await successRequest
      assert.equal(success.status, 409)
    } finally {
      await bookingLock.release()
    }

    await expireHeldBookings()

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })
    const payment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: paymentId,
      },
    })

    assert.equal(booking.status, 'expired')
    assert.equal(payment.status, 'failed')
    assert.equal(payment.paidAt, null)
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
          status: 'succeeded',
        },
      }),
      0,
    )
    assert.equal((await getInventory('8')).reservedQuantity, 0)
  })

  test('failed and cancelled payments leave bookings held until expiry', async () => {
    const failedHold = await createHold()
    const failedCheckout = await checkout(failedHold.holdId)
    const failed = await completePayment(
      failedCheckout.payment.paymentId,
      'fail',
    )

    assert.equal(failed.bookingStatus, 'held')
    assert.equal(failed.payment.status, 'failed')
    assert.equal(failed.payment.failureReason, 'simulated_failure')

    const cancelledHold = await createHold({
      laneId: demoVenue.lanes[1].id,
    })
    const cancelledCheckout = await checkout(cancelledHold.holdId)
    const cancelled = await completePayment(
      cancelledCheckout.payment.paymentId,
      'cancel',
    )

    assert.equal(cancelled.bookingStatus, 'held')
    assert.equal(cancelled.payment.status, 'cancelled')
    assert.equal(cancelled.payment.failureReason, 'simulated_cancellation')

    const bookings = await prisma.booking.findMany({
      where: {
        id: {
          in: [failedHold.holdId, cancelledHold.holdId],
        },
      },
    })

    assert.equal(bookings.length, 2)
    assert.ok(bookings.every((booking) => booking.status === 'held'))
    assert.equal((await getInventory('8')).reservedQuantity, 4)

    await prisma.booking.updateMany({
      where: {
        id: {
          in: [failedHold.holdId, cancelledHold.holdId],
        },
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    assert.equal(await expireHeldBookings(), 2)

    const expiredBookings = await prisma.booking.findMany({
      where: {
        id: {
          in: [failedHold.holdId, cancelledHold.holdId],
        },
      },
      include: {
        shoeReservations: true,
        payments: true,
      },
    })

    assert.ok(expiredBookings.every((booking) => booking.status === 'expired'))
    assert.ok(
      expiredBookings.every((booking) =>
        booking.shoeReservations.every(
          (reservation) => reservation.status === 'expired',
        ),
      ),
    )
    assert.equal((await getInventory('8')).reservedQuantity, 0)
    assert.deepEqual(
      expiredBookings
        .map((booking) => booking.payments[0]?.status)
        .sort(),
      ['cancelled', 'failed'],
    )
  })

  test('expiry cancels a pending payment and prevents later confirmation', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)

    await prisma.booking.update({
      where: {
        id: hold.holdId,
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    const status = await getPayment(checkoutResponse.payment.paymentId)
    assert.equal(status.status, 200)
    const cancelledPayment = paymentDetailsSchema.parse(status.body)
    assert.equal(cancelledPayment.status, 'cancelled')
    assert.equal(cancelledPayment.failureReason, 'hold_expired')

    const result = await simulatePayment(
      checkoutResponse.payment.paymentId,
      'succeed',
    )

    assert.equal(result.status, 409)
    assert.equal(errorBody(result).error.code, 'hold_expired')

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })
    const payment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: checkoutResponse.payment.paymentId,
      },
    })

    assert.equal(booking.status, 'expired')
    assert.equal(payment.status, 'cancelled')
    assert.equal(payment.failureReason, 'hold_expired')
    assert.equal(payment.paidAt, null)
    assert.equal((await getInventory('8')).reservedQuantity, 0)

    assert.equal(
      await prisma.payment.count({
        where: {
          status: 'succeeded',
        },
      }),
      0,
    )
  })

  test('hold expiry cancels pending payments without touching confirmed bookings', async () => {
    const pendingHold = await createHold()
    const pendingCheckout = await checkout(pendingHold.holdId)

    const confirmedHold = await createHold({
      laneId: demoVenue.lanes[1].id,
    })
    const confirmedCheckout = await checkout(confirmedHold.holdId)
    await completePayment(confirmedCheckout.payment.paymentId, 'succeed')

    await prisma.booking.update({
      where: {
        id: pendingHold.holdId,
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    const expiredCount = await expireHeldBookings()

    assert.equal(expiredCount, 1)

    const pendingPayment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: pendingCheckout.payment.paymentId,
      },
    })
    const confirmedPayment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: confirmedCheckout.payment.paymentId,
      },
    })
    const confirmedBooking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: confirmedHold.holdId,
      },
    })

    assert.equal(pendingPayment.status, 'cancelled')
    assert.equal(confirmedPayment.status, 'succeeded')
    assert.equal(confirmedBooking.status, 'confirmed')
  })

  test('concurrent checkout cannot create a pending payment for an expired hold', async () => {
    const hold = await createHold()
    const bookingLock = await holdBookingRowLock(hold.holdId)

    try {
      const checkoutRequest = postCheckout(hold.holdId)
      await waitForRowLockWaiters('bookings', 1)

      await bookingLock.transaction.booking.update({
        where: {
          id: hold.holdId,
        },
        data: {
          holdExpiresAt: new Date(Date.now() - 1_000),
        },
      })

      await bookingLock.release()

      const checkoutResult = await checkoutRequest
      assert.equal(checkoutResult.status, 409)
      assert.equal(errorBody(checkoutResult).error.code, 'hold_expired')
    } finally {
      await bookingLock.release()
    }

    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
        },
      }),
      0,
    )

    assert.equal(await expireHeldBookings(), 1)

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })

    assert.equal(booking.status, 'expired')
    assert.equal((await getInventory('8')).reservedQuantity, 0)
  })

  test('concurrent checkout cannot create a pending payment after confirmation', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)
    const paymentId = checkoutResponse.payment.paymentId
    const bookingLock = await holdBookingRowLock(hold.holdId)

    try {
      const successRequest = simulatePayment(paymentId, 'succeed')
      await waitForRowLockWaiters('bookings', 1)

      const checkoutRequest = postCheckout(hold.holdId)
      await waitForRowLockWaiters('bookings', 2)

      await bookingLock.release()

      const [success, secondCheckout] = await Promise.all([
        successRequest,
        checkoutRequest,
      ])

      assert.equal(success.status, 200)

      if (secondCheckout.status === 201) {
        const response = checkoutResponseSchema.parse(secondCheckout.body)
        assert.equal(response.payment.paymentId, paymentId)
      } else {
        assert.equal(secondCheckout.status, 409)
        assert.equal(
          errorBody(secondCheckout).error.code,
          'booking_already_confirmed',
        )
      }
    } finally {
      await bookingLock.release()
    }

    const booking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: hold.holdId,
      },
    })
    const payments = await prisma.payment.findMany({
      where: {
        bookingId: hold.holdId,
      },
    })

    assert.equal(booking.status, 'confirmed')
    assert.equal(payments.length, 1)
    assert.equal(payments[0]?.status, 'succeeded')
    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
          status: 'pending',
        },
      }),
      0,
    )
  })

  test('rejects checkout for expired, cancelled, and confirmed bookings', async () => {
    const expiredHold = await createHold()
    await prisma.booking.update({
      where: {
        id: expiredHold.holdId,
      },
      data: {
        holdExpiresAt: new Date(Date.now() - 1_000),
      },
    })

    const expired = await postCheckout(expiredHold.holdId)
    assert.equal(expired.status, 409)
    assert.equal(errorBody(expired).error.code, 'hold_expired')
    assert.equal(await prisma.payment.count(), 0)

    const cancelledHold = await createHold({
      laneId: demoVenue.lanes[1].id,
    })
    await prisma.booking.update({
      where: {
        id: cancelledHold.holdId,
      },
      data: {
        status: 'cancelled',
        holdExpiresAt: null,
      },
    })

    const cancelled = await postCheckout(cancelledHold.holdId)
    assert.equal(cancelled.status, 409)
    assert.equal(
      errorBody(cancelled).error.code,
      'booking_not_checkoutable',
    )

    const confirmedHold = await createHold({
      laneId: demoVenue.lanes[2].id,
    })
    const confirmedCheckout = await checkout(confirmedHold.holdId)
    await completePayment(confirmedCheckout.payment.paymentId, 'succeed')

    const confirmed = await postCheckout(confirmedHold.holdId)
    assert.equal(confirmed.status, 409)
    assert.equal(errorBody(confirmed).error.code, 'booking_already_confirmed')

    const missing = await postCheckout(crypto.randomUUID())
    assert.equal(missing.status, 404)
    assert.equal(errorBody(missing).error.code, 'booking_not_found')

    const invalid = await postCheckout('not-a-uuid')
    assert.equal(invalid.status, 400)
    assert.equal(errorBody(invalid).error.code, 'invalid_booking_id')
  })

  test('rejects payment amounts and currencies that do not match the snapshot', async () => {
    const amountHold = await createHold()
    const amountCheckout = await checkout(amountHold.holdId)

    await prisma.payment.update({
      where: {
        id: amountCheckout.payment.paymentId,
      },
      data: {
        amountMinor: amountCheckout.payment.amountMinor + 1,
      },
    })

    const amountResult = await simulatePayment(
      amountCheckout.payment.paymentId,
      'succeed',
    )
    assert.equal(amountResult.status, 409)
    assert.equal(
      errorBody(amountResult).error.code,
      'payment_amount_mismatch',
    )

    const amountPayment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: amountCheckout.payment.paymentId,
      },
    })
    assert.equal(amountPayment.status, 'failed')
    assert.equal(amountPayment.paidAt, null)

    const currencyHold = await createHold({
      laneId: demoVenue.lanes[1].id,
    })
    const currencyCheckout = await checkout(currencyHold.holdId)

    await prisma.payment.update({
      where: {
        id: currencyCheckout.payment.paymentId,
      },
      data: {
        currency: 'USD',
      },
    })

    const currencyResult = await simulatePayment(
      currencyCheckout.payment.paymentId,
      'succeed',
    )
    assert.equal(currencyResult.status, 409)
    assert.equal(
      errorBody(currencyResult).error.code,
      'payment_currency_mismatch',
    )

    const currencyBooking = await prisma.booking.findUniqueOrThrow({
      where: {
        id: currencyHold.holdId,
      },
    })
    assert.equal(currencyBooking.status, 'held')
  })

  test('prevents duplicate successful payments for a booking', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)
    await completePayment(checkoutResponse.payment.paymentId, 'succeed')

    await assert.rejects(
      prisma.payment.create({
        data: {
          bookingId: hold.holdId,
          amountMinor: 310_000,
          currency: 'PKR',
          status: 'succeeded',
          provider: 'simulated',
          providerReference: `sim_${crypto.randomUUID()}`,
          paidAt: new Date(),
        },
      }),
      (error) =>
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002',
    )

    const secondPending = await prisma.payment.create({
      data: {
        bookingId: hold.holdId,
        amountMinor: 310_000,
        currency: 'PKR',
        status: 'pending',
        provider: 'simulated',
        providerReference: `sim_${crypto.randomUUID()}`,
      },
    })

    const secondResult = await simulatePayment(secondPending.id, 'succeed')
    assert.equal(secondResult.status, 409)

    const secondPayment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: secondPending.id,
      },
    })
    assert.equal(secondPayment.status, 'failed')

    assert.equal(
      await prisma.payment.count({
        where: {
          bookingId: hold.holdId,
          status: 'succeeded',
        },
      }),
      1,
    )
  })

  test('retrieves payments and validates payment ids and outcomes', async () => {
    const hold = await createHold()
    const checkoutResponse = await checkout(hold.holdId)

    const found = await getPayment(checkoutResponse.payment.paymentId)
    assert.equal(found.status, 200)
    const details: PaymentDetails = paymentDetailsSchema.parse(found.body)
    assert.equal(details.paymentId, checkoutResponse.payment.paymentId)
    assert.equal(details.status, 'pending')
    assert.equal(details.amountMinor, 310_000)

    const missing = await getPayment(crypto.randomUUID())
    assert.equal(missing.status, 404)
    assert.equal(errorBody(missing).error.code, 'payment_not_found')

    const invalid = await getPayment('not-a-uuid')
    assert.equal(invalid.status, 400)
    assert.equal(errorBody(invalid).error.code, 'invalid_payment_id')

    const invalidOutcome = await request(
      `/api/payments/${checkoutResponse.payment.paymentId}/simulate`,
      {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
        },
        body: JSON.stringify({ outcome: 'refund' }),
      },
    )
    assert.equal(invalidOutcome.status, 400)
    assert.equal(errorBody(invalidOutcome).error.code, 'invalid_request')

    const pendingPayment = await prisma.payment.findUniqueOrThrow({
      where: {
        id: checkoutResponse.payment.paymentId,
      },
    })
    assert.equal(pendingPayment.status, 'pending')
  })
})
