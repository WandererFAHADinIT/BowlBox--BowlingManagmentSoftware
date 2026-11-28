import {
  demoVenue,
  generateBookingStartTimes,
  type AvailabilityResponse,
  type BookingDetails,
  type BookingHoldRequest,
  type BookingHoldResponse,
  type CheckoutResponse,
  type PaymentCompletionResponse,
  type PaymentDetails,
  type SimulatedPaymentOutcome,
} from '@bowlbox/shared'
import { vi } from 'vitest'

const HOLD_ID = '11111111-1111-4111-8111-111111111111'
const PAYMENT_ID = '22222222-2222-4222-8222-222222222222'

interface ApiMockOptions {
  checkoutError?: {
    status: number
    code: string
    message: string
  }
  holdExpiresAt?: string
}

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response
}

function errorResponse(status: number, code: string, message: string) {
  return jsonResponse({ error: { code, message } }, status)
}

export function createBookingApiMock(
  now: Date,
  options: ApiMockOptions = {},
) {
  const calls = {
    venue: 0,
    availability: 0,
    holds: 0,
    checkouts: 0,
    simulations: 0,
    bookings: 0,
  }
  const state: {
    failAvailability: boolean
    holdGate: Promise<void> | null
  } = {
    failAvailability: false,
    holdGate: null,
  }
  const holdRequests: BookingHoldRequest[] = []
  let activeHoldRequest: BookingHoldRequest | null = null
  let activeHold: BookingHoldResponse | null = null

  function availabilityFor(date: string): AvailabilityResponse {
    const startTimes = generateBookingStartTimes(date, demoVenue).filter(
      (start) => new Date(start.startTime).getTime() > now.getTime(),
    )

    return {
      venueId: demoVenue.id,
      date,
      timezone: demoVenue.timezone,
      slots: startTimes.flatMap((start) =>
        demoVenue.lanes.map((lane) => ({
          laneId: lane.id,
          startTime: start.startTime,
          endTime: start.endTime,
          cleanupEndTime: start.cleanupEndTime,
          available: true,
          priceMinor: demoVenue.pricing.lanePerSessionMinor,
        })),
      ),
    }
  }

  function priceBreakdownFor(request: BookingHoldRequest) {
    const shoesMinor = request.shoeSelections.reduce(
      (total, selection) =>
        total + selection.quantity * demoVenue.pricing.shoeRentalPerPairMinor,
      0,
    )
    const totalMinor = demoVenue.pricing.lanePerSessionMinor + shoesMinor

    return {
      currency: demoVenue.currency,
      lineItems: [
        {
          label: 'Lane session',
          amountMinor: demoVenue.pricing.lanePerSessionMinor,
        },
        ...(shoesMinor > 0
          ? [
              {
                label: 'Shoe rental',
                quantity: request.shoeSelections.reduce(
                  (total, selection) => total + selection.quantity,
                  0,
                ),
                amountMinor: shoesMinor,
              },
            ]
          : []),
      ],
      laneTotalMinor: demoVenue.pricing.lanePerSessionMinor,
      shoesTotalMinor: shoesMinor,
      totalMinor,
    }
  }

  function holdFor(request: BookingHoldRequest): BookingHoldResponse {
    const start = generateBookingStartTimes(request.date, demoVenue).find(
      (candidate) => candidate.startTime === request.startTime,
    )

    if (!start) {
      throw new Error('The mock request did not use a valid booking start time.')
    }

    return {
      holdId: HOLD_ID,
      status: 'held',
      expiresAt:
        options.holdExpiresAt ?? new Date(now.getTime() + 10 * 60_000).toISOString(),
      venueId: request.venueId,
      laneId: request.laneId,
      startTime: start.startTime,
      endTime: start.endTime,
      cleanupEndTime: start.cleanupEndTime,
      priceBreakdown: priceBreakdownFor(request),
    }
  }

  function paymentFor(
    status: PaymentDetails['status'],
    amountMinor: number,
    nowIso: string,
  ): PaymentDetails {
    return {
      paymentId: PAYMENT_ID,
      bookingId: HOLD_ID,
      status,
      amountMinor,
      currency: demoVenue.currency,
      provider: 'simulated',
      failureReason:
        status === 'failed'
          ? 'simulated_failure'
          : status === 'cancelled'
            ? 'simulated_cancellation'
            : null,
      createdAt: nowIso,
      updatedAt: nowIso,
      paidAt: status === 'succeeded' ? nowIso : null,
    }
  }

  function bookingFor(): BookingDetails {
    if (!activeHoldRequest || !activeHold) {
      throw new Error('No active hold is available in the mock.')
    }

    const lane = demoVenue.lanes.find(
      (candidate) => candidate.id === activeHoldRequest?.laneId,
    )

    if (!lane) {
      throw new Error('The active hold lane does not exist in the demo venue.')
    }

    return {
      bookingId: HOLD_ID,
      status: 'confirmed',
      venueId: demoVenue.id,
      venueName: demoVenue.name,
      timezone: demoVenue.timezone,
      lane,
      customer: activeHoldRequest.customer,
      startTime: activeHold.startTime,
      endTime: activeHold.endTime,
      cleanupEndTime: activeHold.cleanupEndTime,
      partySize: activeHoldRequest.partySize,
      shoeSelections: activeHoldRequest.shoeSelections,
      priceBreakdown: activeHold.priceBreakdown,
      holdExpiresAt: null,
      createdAt: new Date(now).toISOString(),
    }
  }

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input.toString()
    const method = init?.method ?? 'GET'

    if (url === '/api/venue') {
      calls.venue += 1
      return jsonResponse(demoVenue)
    }

    if (url.startsWith('/api/availability?')) {
      calls.availability += 1

      if (state.failAvailability) {
        return errorResponse(
          503,
          'availability_unavailable',
          'Live availability is temporarily unavailable.',
        )
      }

      const query = new URLSearchParams(url.split('?')[1])
      return jsonResponse(availabilityFor(query.get('date') ?? '2026-11-14'))
    }

    if (url === '/api/bookings/holds' && method === 'POST') {
      calls.holds += 1

      if (state.holdGate) {
        await state.holdGate
      }

      const request = JSON.parse(String(init?.body)) as BookingHoldRequest
      activeHoldRequest = request
      activeHold = holdFor(request)
      holdRequests.push(request)

      return jsonResponse(activeHold, 201)
    }

    if (method === 'POST' && /^\/api\/bookings\/[^/]+\/checkout$/.test(url)) {
      calls.checkouts += 1

      if (options.checkoutError) {
        return errorResponse(
          options.checkoutError.status,
          options.checkoutError.code,
          options.checkoutError.message,
        )
      }

      const bookingId = url.split('/')[3] ?? HOLD_ID
      const payment = paymentFor(
        'pending',
        activeHold?.priceBreakdown.totalMinor ?? 0,
        new Date(now).toISOString(),
      )
      const response: CheckoutResponse = {
        bookingId,
        bookingStatus: 'held',
        payment,
        nextAction: {
          type: 'simulate_payment',
          paymentId: payment.paymentId,
        },
      }

      return jsonResponse(response, 201)
    }

    if (method === 'POST' && /^\/api\/payments\/[^/]+\/simulate$/.test(url)) {
      calls.simulations += 1

      const body = JSON.parse(String(init?.body)) as {
        outcome: SimulatedPaymentOutcome
      }
      const status =
        body.outcome === 'succeed'
          ? 'succeeded'
          : body.outcome === 'fail'
            ? 'failed'
            : 'cancelled'
      const payment = paymentFor(
        status,
        activeHold?.priceBreakdown.totalMinor ?? 0,
        new Date(now).toISOString(),
      )
      const response: PaymentCompletionResponse = {
        bookingId: HOLD_ID,
        bookingStatus: status === 'succeeded' ? 'confirmed' : 'held',
        payment,
      }

      return jsonResponse(response)
    }

    if (method === 'GET' && /^\/api\/bookings\/[^/]+$/.test(url)) {
      calls.bookings += 1
      return jsonResponse(bookingFor())
    }

    throw new Error(`Unexpected mock request: ${method} ${url}`)
  })

  vi.stubGlobal('fetch', fetchMock)

  return {
    fetchMock,
    calls,
    state,
    holdRequests,
  }
}
