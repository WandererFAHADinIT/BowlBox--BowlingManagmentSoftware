import {
  formatZonedIsoString,
  zonedDateTimeToUtc,
  type StaffDashboardOverview,
} from '@bowlbox/shared'

import type { AuthenticatedStaff } from '../auth/types.js'
import { prisma } from '../db/prisma.js'
import { listStaffLanes } from './lanes.js'

export class DashboardError extends Error {
  constructor(
    readonly code: string,
    readonly statusCode: number,
    message: string,
  ) {
    super(message)
    this.name = 'DashboardError'
  }
}

export async function getStaffDashboardOverview(
  venueId: string,
  actor: AuthenticatedStaff,
  now = new Date(),
): Promise<StaffDashboardOverview> {
  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: {
      id: true,
      name: true,
      timezone: true,
      currency: true,
    },
  })

  if (!venue) {
    throw new DashboardError('venue_not_found', 404, 'Venue not found.')
  }

  // Today's date in venue timezone
  const todayDate = formatZonedIsoString(now, venue.timezone).slice(0, 10)
  const startOfDayUtc = zonedDateTimeToUtc(todayDate, 0, venue.timezone)
  const endOfDayUtc = zonedDateTimeToUtc(todayDate, 24 * 60, venue.timezone)

  // Query today's operational bookings
  const bookings = await prisma.booking.findMany({
    where: {
      venueId,
      startAt: {
        gte: startOfDayUtc,
        lt: endOfDayUtc,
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
      source: true,
      status: true,
    },
  })

  const total = bookings.length
  let online = 0
  let walkIn = 0
  let confirmed = 0
  let checkedIn = 0
  let inProgress = 0
  let completed = 0
  let cancelled = 0
  let noShow = 0

  for (const b of bookings) {
    if (b.source === 'online') {
      online += 1
    } else {
      walkIn += 1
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
        break
      case 'completed':
        completed += 1
        break
      case 'cancelled':
        cancelled += 1
        break
      case 'no_show':
        noShow += 1
        break
    }
  }

  // Financial summary: populated only if actor has financial view permissions
  const canViewRevenue =
    actor.permissions.includes('reports.view') ||
    actor.permissions.includes('payments.cash')

  let revenue: StaffDashboardOverview['revenue'] = null

  if (canViewRevenue) {
    const succeededPayments = await prisma.payment.findMany({
      where: {
        status: 'succeeded',
        paidAt: {
          gte: startOfDayUtc,
          lt: endOfDayUtc,
        },
        booking: {
          venueId,
        },
      },
      select: {
        id: true,
        amountMinor: true,
        provider: true,
      },
    })

    let cashMinor = 0
    let cashCount = 0
    let onlineMinor = 0
    let onlineCount = 0

    for (const payment of succeededPayments) {
      if (payment.provider === 'cash') {
        cashMinor += payment.amountMinor
        cashCount += 1
      } else {
        onlineMinor += payment.amountMinor
        onlineCount += 1
      }
    }

    revenue = {
      currency: venue.currency,
      cashMinor,
      cashCount,
      onlineMinor,
      onlineCount,
      totalMinor: cashMinor + onlineMinor,
      totalCount: cashCount + onlineCount,
    }
  }

  // Current real-time lane states
  const lanes = await listStaffLanes(venueId, now)

  return {
    venueId: venue.id,
    venueName: venue.name,
    timezone: venue.timezone,
    date: todayDate,
    bookings: {
      total,
      online,
      walkIn,
      confirmed,
      checkedIn,
      inProgress,
      completed,
      cancelled,
      noShow,
    },
    revenue,
    lanes,
  }
}
