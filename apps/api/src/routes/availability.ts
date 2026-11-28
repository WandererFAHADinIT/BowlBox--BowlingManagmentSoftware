import { Router } from 'express'
import {
  availabilityResponseSchema,
  calendarDateSchema,
  generateBookingStartTimes,
  laneBlockingBookingStatuses,
  zonedDateTimeToUtc,
  type ApiErrorResponse,
  type AvailabilitySlot,
} from '@bowlbox/shared'

import { prisma } from '../db/prisma.js'
import {
  addCalendarDays,
  getLastBookableDate,
  getVenueToday,
  isCalendarDateValid,
  isDateInBookingWindow,
} from '../services/booking-schedule.js'
import { expireHeldBookings } from '../services/hold-expiry.js'
import { findDemoVenue, toVenueSettings } from '../services/venue.js'

export const availabilityRouter = Router()

availabilityRouter.get('/', async (request, response, next) => {
  try {
    const parsedDate = calendarDateSchema.safeParse(request.query.date)

    if (!parsedDate.success) {
      const body: ApiErrorResponse = {
        error: {
          code: 'invalid_date',
          message: 'The date query parameter must use YYYY-MM-DD.',
          details: {
            date: ['Use a calendar date such as 2026-11-14.'],
          },
        },
      }

      response.status(400).json(body)
      return
    }

    const date = parsedDate.data

    if (!isCalendarDateValid(date)) {
      const body: ApiErrorResponse = {
        error: {
          code: 'invalid_date',
          message: 'The requested date is not a real calendar date.',
          details: {
            date: ['Use a valid calendar date such as 2026-11-14.'],
          },
        },
      }

      response.status(400).json(body)
      return
    }

    const venueRecord = await findDemoVenue()

    if (!venueRecord) {
      const body: ApiErrorResponse = {
        error: {
          code: 'venue_not_found',
          message: 'The demo venue has not been seeded.',
        },
      }

      response.status(404).json(body)
      return
    }

    const venue = toVenueSettings(venueRecord)
    const now = new Date()

    if (!isDateInBookingWindow(date, venue, now)) {
      const today = getVenueToday(venue, now)
      const lastBookableDate = getLastBookableDate(venue, now)
      const body: ApiErrorResponse = {
        error: {
          code: 'date_out_of_window',
          message: `Availability can only be requested from ${today} through ${lastBookableDate}.`,
          details: {
            date: [`Choose a date between ${today} and ${lastBookableDate}.`],
          },
        },
      }

      response.status(400).json(body)
      return
    }

    await expireHeldBookings(now)

    const activeLanes = venue.lanes.filter((lane) => lane.status === 'active')
    const dayStart = zonedDateTimeToUtc(date, 0, venue.timezone)
    const dayEnd = zonedDateTimeToUtc(addCalendarDays(date, 1), 0, venue.timezone)
    const nonHeldBlockingStatuses = laneBlockingBookingStatuses.filter(
      (status) => status !== 'held',
    )

    const bookings =
      activeLanes.length === 0
        ? []
        : await prisma.booking.findMany({
            where: {
              laneId: {
                in: activeLanes.map((lane) => lane.id),
              },
              startAt: {
                lt: dayEnd,
              },
              blockEndAt: {
                gt: dayStart,
              },
              OR: [
                {
                  status: {
                    in: nonHeldBlockingStatuses,
                  },
                },
                {
                  status: 'held',
                  holdExpiresAt: {
                    gt: now,
                  },
                },
              ],
            },
            select: {
              laneId: true,
              startAt: true,
              blockEndAt: true,
            },
          })

    const laneBlocks =
      activeLanes.length === 0
        ? []
        : await prisma.laneBlock.findMany({
            where: {
              venueId: venue.id,
              laneId: {
                in: activeLanes.map((lane) => lane.id),
              },
              endedAt: null,
              startAt: {
                lt: dayEnd,
              },
              endAt: {
                gt: dayStart,
              },
            },
            select: {
              laneId: true,
              startAt: true,
              endAt: true,
            },
          })

    const nowMs = now.getTime()
    const startTimes = generateBookingStartTimes(date, venue).filter(
      (startTime) => new Date(startTime.startTime).getTime() > nowMs,
    )

    const slots: AvailabilitySlot[] = []

    for (const startTime of startTimes) {
      const slotStart = new Date(startTime.startTime)
      const slotEnd = new Date(startTime.cleanupEndTime)

      for (const lane of activeLanes) {
        const isBooked = bookings.some(
          (booking) =>
            booking.laneId === lane.id &&
            booking.startAt.getTime() < slotEnd.getTime() &&
            booking.blockEndAt.getTime() > slotStart.getTime(),
        )
        const isBlocked = laneBlocks.some(
          (block) =>
            block.laneId === lane.id &&
            block.startAt.getTime() < slotEnd.getTime() &&
            block.endAt.getTime() > slotStart.getTime(),
        )

        slots.push({
          laneId: lane.id,
          startTime: startTime.startTime,
          endTime: startTime.endTime,
          cleanupEndTime: startTime.cleanupEndTime,
          available: !isBooked && !isBlocked,
          priceMinor: venue.pricing.lanePerSessionMinor,
        })
      }
    }

    response.json(
      availabilityResponseSchema.parse({
        venueId: venue.id,
        date,
        timezone: venue.timezone,
        slots,
      }),
    )
  } catch (error) {
    next(error)
  }
})
