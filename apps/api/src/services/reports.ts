import {
  formatZonedIsoString,
  parseCalendarDate,
  parseTimeToMinutes,
  zonedDateTimeToUtc,
  type DailyBookingMetric,
  type DailyRevenueMetric,
  type ReportsQuery,
  type StaffReportsResponse,
} from '@bowlbox/shared'

import { prisma } from '../db/prisma.js'
import { addCalendarDays } from './booking-schedule.js'

export class ReportsError extends Error {
  constructor(
    readonly code: string,
    readonly statusCode: number,
    message: string,
  ) {
    super(message)
    this.name = 'ReportsError'
  }
}

export async function getStaffReports(
  venueId: string,
  query: ReportsQuery,
  _now = new Date(),
): Promise<StaffReportsResponse> {
  const { startDate, endDate } = query

  if (startDate > endDate) {
    throw new ReportsError(
      'invalid_date_range',
      400,
      'The start date cannot be after the end date.',
    )
  }

  const [y1, m1, d1] = parseCalendarDate(startDate)
  const [y2, m2, d2] = parseCalendarDate(endDate)
  const utc1 = Date.UTC(y1, m1 - 1, d1)
  const utc2 = Date.UTC(y2, m2 - 1, d2)
  const daysCount = Math.round((utc2 - utc1) / (24 * 60 * 60 * 1000)) + 1

  if (daysCount > 90) {
    throw new ReportsError(
      'date_range_too_large',
      400,
      'The report date range cannot exceed 90 days.',
    )
  }

  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      id: true,
      name: true,
      timezone: true,
      currency: true,
      openingTime: true,
      closingTime: true,
      playDurationMinutes: true,
      lanes: {
        select: { id: true },
      },
    },
  })

  if (!venue) {
    throw new ReportsError('venue_not_found', 404, 'Venue not found.')
  }

  const lanesCount = venue.lanes.length
  const startUtc = zonedDateTimeToUtc(startDate, 0, venue.timezone)
  const endUtc = zonedDateTimeToUtc(endDate, 24 * 60, venue.timezone)

  // Pre-populate daily buckets for continuous time series
  const dailyBookingMap = new Map<string, DailyBookingMetric>()
  const dailyRevenueMap = new Map<string, DailyRevenueMetric>()

  for (let i = 0; i < daysCount; i++) {
    const curDate = addCalendarDays(startDate, i)
    dailyBookingMap.set(curDate, {
      date: curDate,
      total: 0,
      online: 0,
      walkIn: 0,
      completed: 0,
      cancelled: 0,
      noShow: 0,
    })
    dailyRevenueMap.set(curDate, {
      date: curDate,
      cashMinor: 0,
      onlineMinor: 0,
      totalMinor: 0,
      paymentCount: 0,
    })
  }

  // Fetch operational bookings in the date range
  const bookings = await prisma.booking.findMany({
    where: {
      venueId,
      startAt: {
        gte: startUtc,
        lt: endUtc,
      },
      status: {
        in: [
          'confirmed',
          'checked_in',
          'in_progress',
          'completed',
          'cancelled',
          'no_show',
        ],
      },
    },
    select: {
      id: true,
      startAt: true,
      actualStartAt: true,
      actualEndAt: true,
      source: true,
      startMode: true,
      status: true,
      partySize: true,
      snapshotShoeRentalQuantity: true,
    },
    orderBy: {
      startAt: 'asc',
    },
  })

  let totalBookings = 0
  let onlineBookings = 0
  let walkInBookings = 0
  let confirmed = 0
  let checkedIn = 0
  let inProgress = 0
  let completed = 0
  let cancelled = 0
  let noShow = 0

  let scheduledOnline = 0
  let scheduledWalkIn = 0
  let immediateWalkIn = 0

  let bowlersServed = 0
  let shoesRented = 0
  let utilizedMinutes = 0

  for (const b of bookings) {
    totalBookings += 1

    const bookingLocalDate = formatZonedIsoString(b.startAt, venue.timezone).slice(
      0,
      10,
    )
    const dayMetric = dailyBookingMap.get(bookingLocalDate)

    if (dayMetric) {
      dayMetric.total += 1
    }

    if (b.source === 'online') {
      onlineBookings += 1
      scheduledOnline += 1
      if (dayMetric) {
        dayMetric.online += 1
      }
    } else {
      walkInBookings += 1
      if (b.startMode === 'immediate') {
        immediateWalkIn += 1
      } else {
        scheduledWalkIn += 1
      }
      if (dayMetric) {
        dayMetric.walkIn += 1
      }
    }

    switch (b.status) {
      case 'confirmed':
        confirmed += 1
        break
      case 'checked_in':
        checkedIn += 1
        break
      case 'in_progress':
        inProgress += 1
        bowlersServed += b.partySize
        shoesRented += b.snapshotShoeRentalQuantity
        utilizedMinutes += venue.playDurationMinutes
        break
      case 'completed':
        completed += 1
        if (dayMetric) {
          dayMetric.completed += 1
        }
        bowlersServed += b.partySize
        shoesRented += b.snapshotShoeRentalQuantity
        if (b.actualStartAt && b.actualEndAt) {
          const playedMinutes = Math.round(
            (b.actualEndAt.getTime() - b.actualStartAt.getTime()) / 60_000,
          )
          utilizedMinutes += Math.max(1, playedMinutes)
        } else {
          utilizedMinutes += venue.playDurationMinutes
        }
        break
      case 'cancelled':
        cancelled += 1
        if (dayMetric) {
          dayMetric.cancelled += 1
        }
        break
      case 'no_show':
        noShow += 1
        if (dayMetric) {
          dayMetric.noShow += 1
        }
        break
    }
  }

  // Fetch succeeded payments in the date range
  const payments = await prisma.payment.findMany({
    where: {
      status: 'succeeded',
      paidAt: {
        gte: startUtc,
        lt: endUtc,
      },
      booking: {
        venueId,
      },
    },
    select: {
      id: true,
      amountMinor: true,
      provider: true,
      paidAt: true,
    },
    orderBy: {
      paidAt: 'asc',
    },
  })

  let cashMinor = 0
  let cashCount = 0
  let onlineMinor = 0
  let onlineCount = 0

  for (const p of payments) {
    const paymentDate = p.paidAt
      ? formatZonedIsoString(p.paidAt, venue.timezone).slice(0, 10)
      : startDate

    const revMetric = dailyRevenueMap.get(paymentDate)

    if (p.provider === 'cash') {
      cashMinor += p.amountMinor
      cashCount += 1
      if (revMetric) {
        revMetric.cashMinor += p.amountMinor
        revMetric.totalMinor += p.amountMinor
        revMetric.paymentCount += 1
      }
    } else {
      onlineMinor += p.amountMinor
      onlineCount += 1
      if (revMetric) {
        revMetric.onlineMinor += p.amountMinor
        revMetric.totalMinor += p.amountMinor
        revMetric.paymentCount += 1
      }
    }
  }

  // Lane capacity calculation
  const openMin = parseTimeToMinutes(venue.openingTime)
  const closeMin = parseTimeToMinutes(venue.closingTime)
  const dailyOperatingMinutes = Math.max(0, closeMin - openMin)
  const totalOperatingHours = Math.round(((dailyOperatingMinutes * daysCount) / 60) * 10) / 10
  const totalLaneCapacityMinutes = daysCount * lanesCount * dailyOperatingMinutes

  const utilizationRatePercent =
    totalLaneCapacityMinutes > 0
      ? Math.min(
          100,
          Math.round((utilizedMinutes / totalLaneCapacityMinutes) * 1000) / 10,
        )
      : 0

  return {
    venueId: venue.id,
    venueName: venue.name,
    currency: venue.currency,
    timezone: venue.timezone,
    dateRange: {
      startDate,
      endDate,
      daysCount,
    },
    bookingReport: {
      totalBookings,
      onlineBookings,
      walkInBookings,
      byStatus: {
        confirmed,
        checkedIn,
        inProgress,
        completed,
        cancelled,
        noShow,
      },
      cancellationCount: cancelled,
      noShowCount: noShow,
      dailyBreakdown: Array.from(dailyBookingMap.values()),
    },
    revenueReport: {
      currency: venue.currency,
      cashMinor,
      cashCount,
      onlineMinor,
      onlineCount,
      totalMinor: cashMinor + onlineMinor,
      totalCount: cashCount + onlineCount,
      dailyBreakdown: Array.from(dailyRevenueMap.values()),
    },
    operationalReport: {
      completedSessions: completed,
      cancelledSessions: cancelled,
      noShowSessions: noShow,
      walkInVsScheduled: {
        scheduledOnline,
        scheduledWalkIn,
        immediateWalkIn,
      },
      laneUtilization: {
        totalOperatingHours,
        totalLaneCapacityMinutes,
        utilizedMinutes,
        utilizationRatePercent,
        formulaDescription:
          'Utilized play minutes divided by total lane capacity minutes across the period.',
      },
      bowlersServed,
      shoesRented,
    },
  }
}
