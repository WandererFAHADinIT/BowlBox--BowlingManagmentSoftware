import { Router, type Request, type Response } from 'express'
import {
  cancelBookingRequestSchema,
  createWalkInBookingRequestSchema,
  staffBookingListResponseSchema,
  staffWalkInBookingListResponseSchema,
  type BookingStartTime,
  type BookingStatus,
  type VenueSettings,
} from '@bowlbox/shared'

import { requirePermission } from '../auth/middleware.js'
import type { AuthenticatedStaff } from '../auth/types.js'
import { sendApiError, validationDetails } from '../http/api-error.js'
import {
  toStaffBooking,
  toStaffWalkInBooking,
} from '../http/booking-response.js'
import {
  toCancelPendingPaymentResponse,
  toCashPaymentResponse,
} from '../http/payment-response.js'
import {
  BookingLifecycleError,
  cancelBooking,
  checkInBooking,
  completeBookingSession,
  issueBookingShoes,
  listStaffBookings,
  markBookingNoShow,
  returnBookingShoes,
  startBookingSession,
} from '../services/booking-lifecycle.js'
import {
  createWalkInBooking,
  InsufficientShoeInventoryError,
  isLaneOverlapError,
  LaneBlockConflictError,
  LaneNotBookableError,
} from '../services/bookings.js'
import {
  findBookingStartTime,
  findImmediateBookingStart,
  getLastBookableDate,
  getVenueToday,
  isCalendarDateValid,
  isDateInBookingWindow,
} from '../services/booking-schedule.js'
import {
  cancelPendingWalkInPayment,
  CashPaymentError,
  collectCashPayment,
  listCashCollectableWalkIns,
} from '../services/cash-payments.js'
import { expireHeldBookings } from '../services/hold-expiry.js'
import { findVenueById, toVenueSettings } from '../services/venue.js'

export const staffBookingsRouter = Router()

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function sendLifecycleError(
  response: Response,
  error: unknown,
): boolean {
  if (!(error instanceof BookingLifecycleError)) {
    return false
  }

  sendApiError(response, error.statusCode, error.code, error.message)
  return true
}

function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
}

function sendCashPaymentError(
  response: Response,
  error: unknown,
): boolean {
  if (!(error instanceof CashPaymentError)) {
    return false
  }

  sendApiError(response, error.statusCode, error.code, error.message)
  return true
}

function actorOrError(
  request: Request,
  response: Response,
): AuthenticatedStaff | null {
  if (request.staff) {
    return request.staff
  }

  sendApiError(
    response,
    401,
    'authentication_required',
    'Sign in with a staff account to continue.',
  )
  return null
}

function validateShoeSelections(
  venue: VenueSettings,
  selections: readonly { size: string; quantity: number }[],
  response: Response,
): boolean {
  const seenShoeSizes = new Set<string>()

  for (const selection of selections) {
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
      return false
    }

    seenShoeSizes.add(selection.size)

    const shoeSize = venue.shoeSizes.find(
      (shoe) => shoe.size === selection.size,
    )

    if (!shoeSize) {
      sendApiError(
        response,
        400,
        'invalid_shoe_size',
        `Shoe size ${selection.size} is not offered by this venue.`,
        {
          shoeSelections: ['Choose an available shoe size.'],
        },
      )
      return false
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
      return false
    }
  }

  return true
}

staffBookingsRouter.post(
  '/walk-ins',
  requirePermission('bookings.manage'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const parsedRequest = createWalkInBookingRequestSchema.safeParse(
        request.body,
      )

      if (!parsedRequest.success) {
        sendApiError(
          response,
          400,
          'invalid_request',
          'The walk-in booking request is invalid.',
          validationDetails(parsedRequest.error.issues),
        )
        return
      }

      const walkInRequest = parsedRequest.data

      if (
        walkInRequest.mode === 'scheduled' &&
        !isCalendarDateValid(walkInRequest.date)
      ) {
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

      const venueRecord = await findVenueById(actor.user.venueId)

      if (!venueRecord) {
        sendApiError(
          response,
          404,
          'venue_not_found',
          'The venue does not exist.',
        )
        return
      }

      const venue = toVenueSettings(venueRecord)
      const lane = venue.lanes.find(
        (candidate) => candidate.id === walkInRequest.laneId,
      )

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

      if (walkInRequest.partySize > venue.maxBowlersPerLane) {
        sendApiError(
          response,
          400,
          'party_size_exceeds_maximum',
          `This lane allows at most ${venue.maxBowlersPerLane} bowlers.`,
          {
            partySize: [
              `Use a party size from 1 to ${venue.maxBowlersPerLane}.`,
            ],
          },
        )
        return
      }

      let start: BookingStartTime | null

      if (walkInRequest.mode === 'scheduled') {
        if (!isDateInBookingWindow(walkInRequest.date, venue)) {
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

        start = findBookingStartTime(
          walkInRequest.date,
          walkInRequest.startTime,
          venue,
        )

        if (!start) {
          sendApiError(
            response,
            400,
            'invalid_start_time',
            'The requested start time is not part of this venue booking grid.',
          )
          return
        }

        if (new Date(start.startTime).getTime() <= Date.now()) {
          sendApiError(
            response,
            400,
            'start_time_in_past',
            'The requested start time has already passed.',
          )
          return
        }
      } else {
        start = findImmediateBookingStart(venue)

        if (!start) {
          sendApiError(
            response,
            409,
            'outside_opening_hours',
            'The venue is closed or the session would exceed closing time.',
          )
          return
        }
      }

      if (
        !validateShoeSelections(
          venue,
          walkInRequest.shoeSelections,
          response,
        )
      ) {
        return
      }

      try {
        const booking = await createWalkInBooking({
          venue,
          laneId: walkInRequest.laneId,
          customer: walkInRequest.customer,
          start,
          partySize: walkInRequest.partySize,
          shoeSelections: walkInRequest.shoeSelections,
          startMode: walkInRequest.mode,
          staffNote: walkInRequest.staffNote,
          actor,
          ipAddress: request.ip,
        })

        response.status(201).json(toStaffWalkInBooking(booking))
      } catch (error) {
        if (error instanceof InsufficientShoeInventoryError) {
          sendApiError(
            response,
            409,
            'insufficient_shoe_inventory',
            error.message,
            {
              shoeSelections: [error.message],
            },
          )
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
  },
)

staffBookingsRouter.get(
  '/walk-ins',
  requirePermission('payments.cash'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookings = await listCashCollectableWalkIns(actor.user.venueId)

      response.json(
        staffWalkInBookingListResponseSchema.parse({
          bookings: bookings.map(toStaffWalkInBooking),
        }),
      )
    } catch (error) {
      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/walk-ins/:bookingId/cash-payments',
  requirePermission('payments.cash'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const payment = await collectCashPayment({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        ipAddress: request.ip,
      })

      response.status(201).json(toCashPaymentResponse(payment))
    } catch (error) {
      if (sendCashPaymentError(response, error)) {
        return
      }

      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/walk-ins/:bookingId/cancel-pending-payment',
  requirePermission('payments.cash'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const payment = await cancelPendingWalkInPayment({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        ipAddress: request.ip,
      })

      response.json(toCancelPendingPaymentResponse(payment))
    } catch (error) {
      if (sendCashPaymentError(response, error)) {
        return
      }

      next(error)
    }
  },
)

staffBookingsRouter.get(
  '/',
  requirePermission('bookings.view'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const date =
        typeof request.query.date === 'string'
          ? request.query.date.trim()
          : undefined
      const status =
        typeof request.query.status === 'string'
          ? (request.query.status.trim() as BookingStatus)
          : undefined
      const limit =
        typeof request.query.limit === 'string'
          ? Number.parseInt(request.query.limit, 10) || 50
          : 50

      const bookings = await listStaffBookings({
        venueId: actor.user.venueId,
        date,
        status,
        limit,
      })

      response.json(
        staffBookingListResponseSchema.parse({
          bookings: bookings.map((b) =>
            toStaffBooking(b, new Date(), actor.permissions),
          ),
        }),
      )
    } catch (error) {
      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/:bookingId/check-in',
  requirePermission('bookings.transition'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const booking = await checkInBooking({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        ipAddress: request.ip,
      })

      response.json(toStaffBooking(booking, new Date(), actor.permissions))
    } catch (error) {
      if (sendLifecycleError(response, error)) {
        return
      }

      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/:bookingId/start',
  requirePermission('bookings.transition'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const booking = await startBookingSession({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        ipAddress: request.ip,
      })

      response.json(toStaffBooking(booking, new Date(), actor.permissions))
    } catch (error) {
      if (sendLifecycleError(response, error)) {
        return
      }

      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/:bookingId/complete',
  requirePermission('bookings.transition'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const booking = await completeBookingSession({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        ipAddress: request.ip,
      })

      response.json(toStaffBooking(booking, new Date(), actor.permissions))
    } catch (error) {
      if (sendLifecycleError(response, error)) {
        return
      }

      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/:bookingId/cancel',
  requirePermission('bookings.manage'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const parsedBody = cancelBookingRequestSchema.safeParse(request.body)
      const reason = parsedBody.success ? parsedBody.data.reason : undefined

      const booking = await cancelBooking({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        reason,
        ipAddress: request.ip,
      })

      response.json(toStaffBooking(booking, new Date(), actor.permissions))
    } catch (error) {
      if (sendLifecycleError(response, error)) {
        return
      }

      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/:bookingId/no-show',
  requirePermission('bookings.manage'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const booking = await markBookingNoShow({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        ipAddress: request.ip,
      })

      response.json(toStaffBooking(booking, new Date(), actor.permissions))
    } catch (error) {
      if (sendLifecycleError(response, error)) {
        return
      }

      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/:bookingId/shoes/issue',
  requirePermission('bookings.transition'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const booking = await issueBookingShoes({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        ipAddress: request.ip,
      })

      response.json(toStaffBooking(booking, new Date(), actor.permissions))
    } catch (error) {
      if (sendLifecycleError(response, error)) {
        return
      }

      next(error)
    }
  },
)

staffBookingsRouter.post(
  '/:bookingId/shoes/return',
  requirePermission('bookings.transition'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const bookingId = routeParam(request.params.bookingId)

      if (!UUID_PATTERN.test(bookingId)) {
        sendApiError(
          response,
          400,
          'invalid_booking_id',
          'The booking id must be a UUID.',
        )
        return
      }

      const booking = await returnBookingShoes({
        venueId: actor.user.venueId,
        bookingId,
        actor,
        ipAddress: request.ip,
      })

      response.json(toStaffBooking(booking, new Date(), actor.permissions))
    } catch (error) {
      if (sendLifecycleError(response, error)) {
        return
      }

      next(error)
    }
  },
)
