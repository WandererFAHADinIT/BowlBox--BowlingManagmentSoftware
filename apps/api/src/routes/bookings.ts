import { Router } from 'express'
import {
  bookingHoldRequestSchema,
  bookingHoldResponseSchema,
  formatZonedIsoString,
  type BookingHoldResponse,
} from '@bowlbox/shared'

import {
  loadActiveStaffSession,
  readSessionToken,
} from '../auth/session.js'
import { sendApiError, validationDetails } from '../http/api-error.js'
import {
  priceFromBooking,
  toBookingDetails,
} from '../http/booking-response.js'
import { sendPaymentFlowError } from '../http/payment-error.js'
import { toCheckoutResponse } from '../http/payment-response.js'
import {
  createBookingHold,
  findBookingById,
  InsufficientShoeInventoryError,
  isLaneOverlapError,
  LaneBlockConflictError,
  LaneNotBookableError,
  type BookingRecord,
} from '../services/bookings.js'
import {
  findBookingStartTime,
  getLastBookableDate,
  getVenueToday,
  isCalendarDateValid,
  isDateInBookingWindow,
} from '../services/booking-schedule.js'
import { expireHeldBookings } from '../services/hold-expiry.js'
import { initiateCheckout } from '../services/payments.js'
import { findVenueById, toVenueSettings } from '../services/venue.js'

export const bookingsRouter = Router()

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function toBookingHoldResponse(
  booking: BookingRecord,
): BookingHoldResponse {
  const timezone = booking.venue.timezone

  if (!booking.holdExpiresAt) {
    throw new Error('A held booking must have a hold expiry timestamp.')
  }

  return bookingHoldResponseSchema.parse({
    holdId: booking.id,
    status: 'held',
    expiresAt: formatZonedIsoString(booking.holdExpiresAt, timezone),
    venueId: booking.venueId,
    laneId: booking.laneId,
    startTime: formatZonedIsoString(booking.startAt, timezone),
    endTime: formatZonedIsoString(booking.playEndAt, timezone),
    cleanupEndTime: formatZonedIsoString(booking.blockEndAt, timezone),
    priceBreakdown: priceFromBooking(booking),
  })
}

bookingsRouter.post('/holds', async (request, response, next) => {
  try {
    const parsedRequest = bookingHoldRequestSchema.safeParse(request.body)

    if (!parsedRequest.success) {
      sendApiError(
        response,
        400,
        'invalid_request',
        'The booking hold request is invalid.',
        validationDetails(parsedRequest.error.issues),
      )
      return
    }

    const holdRequest = parsedRequest.data

    if (!isCalendarDateValid(holdRequest.date)) {
      sendApiError(
        response,
        400,
        'invalid_date',
        'The requested date is not a real calendar date.',
        {
          date: ['Use a valid calendar date such as 2026-11-14.'],
        },
      )
      return
    }

    await expireHeldBookings()

    const venueRecord = await findVenueById(holdRequest.venueId)

    if (!venueRecord) {
      sendApiError(response, 404, 'venue_not_found', 'The venue does not exist.')
      return
    }

    const venue = toVenueSettings(venueRecord)

    if (!isDateInBookingWindow(holdRequest.date, venue)) {
      sendApiError(
        response,
        400,
        'date_out_of_window',
        `Bookings are only accepted from ${getVenueToday(venue)} through ${getLastBookableDate(venue)}.`,
        {
          date: [
            `Choose a date between ${getVenueToday(venue)} and ${getLastBookableDate(venue)}.`,
          ],
        },
      )
      return
    }

    const lane = venue.lanes.find((candidate) => candidate.id === holdRequest.laneId)

    if (!lane) {
      sendApiError(
        response,
        400,
        'invalid_lane',
        'The requested lane does not exist at this venue.',
      )
      return
    }

    if (lane.status !== 'active') {
      sendApiError(
        response,
        409,
        'lane_not_bookable',
        'The requested lane is not available for booking.',
      )
      return
    }

    if (holdRequest.partySize > venue.maxBowlersPerLane) {
      sendApiError(
        response,
        400,
        'party_size_exceeds_maximum',
        `This lane allows at most ${venue.maxBowlersPerLane} bowlers.`,
        {
          partySize: [`Use a party size from 1 to ${venue.maxBowlersPerLane}.`],
        },
      )
      return
    }

    const startTime = findBookingStartTime(
      holdRequest.date,
      holdRequest.startTime,
      venue,
    )

    if (!startTime) {
      sendApiError(
        response,
        400,
        'invalid_start_time',
        'The requested start time is not part of this venue booking grid.',
      )
      return
    }

    if (new Date(startTime.startTime).getTime() <= Date.now()) {
      sendApiError(
        response,
        400,
        'start_time_in_past',
        'The requested start time has already passed.',
      )
      return
    }

    const seenShoeSizes = new Set<string>()

    for (const selection of holdRequest.shoeSelections) {
      if (seenShoeSizes.has(selection.size)) {
        sendApiError(
          response,
          400,
          'duplicate_shoe_size',
          `Shoe size ${selection.size} appears more than once.`,
          {
            shoeSelections: ['Combine duplicate sizes into one selection.'],
          },
        )
        return
      }

      seenShoeSizes.add(selection.size)

      const shoeSize = venue.shoeSizes.find((shoe) => shoe.size === selection.size)

      if (!shoeSize) {
        sendApiError(
          response,
          400,
          'invalid_shoe_size',
          `Shoe size ${selection.size} is not offered by this venue.`,
          {
            shoeSelections: [`Choose an available shoe size.`],
          },
        )
        return
      }

      if (shoeSize.inStock < selection.quantity) {
        sendApiError(
          response,
          409,
          'insufficient_shoe_inventory',
          `There are not enough size ${selection.size} shoes available.`,
          {
            shoeSelections: [
              `Only ${shoeSize.inStock} pair(s) of size ${selection.size} are currently available.`,
            ],
          },
        )
        return
      }
    }

    try {
      const booking = await createBookingHold({
        request: holdRequest,
        venue,
        start: startTime,
      })

      response.status(201).json(toBookingHoldResponse(booking))
    } catch (error) {
      if (error instanceof InsufficientShoeInventoryError) {
        sendApiError(response, 409, 'insufficient_shoe_inventory', error.message, {
          shoeSelections: [error.message],
        })
        return
      }

      if (error instanceof LaneNotBookableError) {
        sendApiError(
          response,
          409,
          'lane_not_bookable',
          'The requested lane is not available for booking.',
        )
        return
      }

      if (error instanceof LaneBlockConflictError) {
        sendApiError(
          response,
          409,
          'lane_block_conflict',
          'The requested lane is blocked for cleaning or maintenance during that time.',
        )
        return
      }

      if (isLaneOverlapError(error)) {
        sendApiError(
          response,
          409,
          'lane_conflict',
          'That lane and start time are no longer available.',
        )
        return
      }

      next(error)
    }
  } catch (error) {
    next(error)
  }
})

bookingsRouter.post('/:id/checkout', async (request, response, next) => {
  try {
    const bookingId = request.params.id

    if (!UUID_PATTERN.test(bookingId)) {
      sendApiError(
        response,
        400,
        'invalid_booking_id',
        'The booking id must be a UUID.',
      )
      return
    }

    const payment = await initiateCheckout(bookingId)

    response.status(201).json(toCheckoutResponse(payment))
  } catch (error) {
    if (sendPaymentFlowError(response, error)) {
      return
    }

    next(error)
  }
})

bookingsRouter.get('/:id', async (request, response, next) => {
  try {
    const bookingId = request.params.id

    if (!UUID_PATTERN.test(bookingId)) {
      sendApiError(
        response,
        400,
        'invalid_booking_id',
        'The booking id must be a UUID.',
      )
      return
    }

    await expireHeldBookings()

    const booking = await findBookingById(bookingId)

    if (!booking) {
      sendApiError(response, 404, 'booking_not_found', 'The booking does not exist.')
      return
    }

    if (booking.source === 'walk_in') {
      const token = readSessionToken(request.headers.cookie)
      const session = token ? await loadActiveStaffSession(token) : null

      if (!session || session.user.venueId !== booking.venueId) {
        sendApiError(
          response,
          404,
          'booking_not_found',
          'The booking does not exist.',
        )
        return
      }
    }

    response.json(toBookingDetails(booking))
  } catch (error) {
    next(error)
  }
})
