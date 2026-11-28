import type { Prisma } from '@prisma/client'
import type { BookingStatus } from '@bowlbox/shared'

import { writeAuditEvent } from '../audit/audit-events.js'
import type { AuthenticatedStaff } from '../auth/types.js'
import { prisma } from '../db/prisma.js'
import { bookingInclude } from './bookings.js'

export type BookingLifecycleErrorCode =
  | 'booking_not_found'
  | 'invalid_booking_status'
  | 'check_in_too_early'
  | 'check_in_window_passed'
  | 'lane_not_active'
  | 'lane_blocked'
  | 'no_show_grace_period_active'
  | 'no_shoes_to_issue'
  | 'no_shoes_to_return'

export class BookingLifecycleError extends Error {
  constructor(
    readonly code: BookingLifecycleErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message)
    this.name = 'BookingLifecycleError'
  }
}

export const staffBookingInclude = {
  ...bookingInclude,
  payments: {
    orderBy: {
      createdAt: 'desc',
    },
    take: 10,
  },
} satisfies Prisma.BookingInclude

export type FullBookingRecord = Prisma.BookingGetPayload<{
  include: typeof staffBookingInclude
}>

interface LifecycleBaseInput {
  venueId: string
  bookingId: string
  actor: AuthenticatedStaff
  ipAddress?: string | null
  now?: Date
}

async function lockBooking(
  transaction: Prisma.TransactionClient,
  venueId: string,
  bookingId: string,
): Promise<FullBookingRecord> {
  const rows = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "bookings"
    WHERE "id" = ${bookingId}::uuid
      AND "venueId" = ${venueId}
    FOR UPDATE
  `

  if (rows.length === 0) {
    throw new BookingLifecycleError(
      'booking_not_found',
      404,
      'The booking does not exist at this venue.',
    )
  }

  return transaction.booking.findUniqueOrThrow({
    where: {
      id: bookingId,
    },
    include: staffBookingInclude,
  })
}

export async function checkInBooking({
  venueId,
  bookingId,
  actor,
  ipAddress,
  now = new Date(),
}: LifecycleBaseInput): Promise<FullBookingRecord> {
  return prisma.$transaction(async (transaction) => {
    const booking = await lockBooking(transaction, venueId, bookingId)

    if (booking.status === 'checked_in') {
      return booking
    }

    if (booking.status !== 'confirmed') {
      throw new BookingLifecycleError(
        'invalid_booking_status',
        409,
        `Only confirmed bookings can be checked in; current status is "${booking.status}".`,
      )
    }

    const startMs = booking.startAt.getTime()
    const nowMs = now.getTime()
    const thirtyMinBefore = startMs - 30 * 60_000
    const tenMinAfter = startMs + 10 * 60_000

    if (nowMs < thirtyMinBefore) {
      throw new BookingLifecycleError(
        'check_in_too_early',
        409,
        'Check-in is only available starting 30 minutes before the scheduled start time.',
      )
    }

    if (nowMs > tenMinAfter) {
      throw new BookingLifecycleError(
        'check_in_window_passed',
        409,
        'The check-in window and 10-minute grace period have passed.',
      )
    }

    const updated = await transaction.booking.update({
      where: { id: bookingId },
      data: { status: 'checked_in' },
      include: staffBookingInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'booking.checked_in',
      entityType: 'Booking',
      entityId: bookingId,
      details: {
        laneId: booking.laneId,
        scheduledStartAt: booking.startAt.toISOString(),
        checkedInAt: now.toISOString(),
      },
      ipAddress,
    })

    return updated
  })
}

export async function startBookingSession({
  venueId,
  bookingId,
  actor,
  ipAddress,
  now = new Date(),
}: LifecycleBaseInput): Promise<FullBookingRecord> {
  return prisma.$transaction(async (transaction) => {
    const booking = await lockBooking(transaction, venueId, bookingId)

    if (booking.status === 'in_progress') {
      return booking
    }

    if (booking.status !== 'checked_in') {
      throw new BookingLifecycleError(
        'invalid_booking_status',
        409,
        `Only checked-in bookings can start; current status is "${booking.status}".`,
      )
    }

    const laneRows = await transaction.$queryRaw<
      Array<{ id: string; status: string }>
    >`
      SELECT "id", "status"::text AS "status"
      FROM "lanes"
      WHERE "id" = ${booking.laneId}
        AND "venueId" = ${venueId}
      FOR UPDATE
    `
    const lane = laneRows[0]

    if (!lane || lane.status !== 'active') {
      throw new BookingLifecycleError(
        'lane_not_active',
        409,
        `The lane is currently "${lane?.status ?? 'missing'}" and cannot start sessions.`,
      )
    }

    const activeBlock = await transaction.laneBlock.findFirst({
      where: {
        venueId,
        laneId: booking.laneId,
        endedAt: null,
        startAt: { lt: booking.blockEndAt },
        endAt: { gt: now },
      },
      select: { id: true, reason: true },
    })

    if (activeBlock) {
      throw new BookingLifecycleError(
        'lane_blocked',
        409,
        `The lane is currently blocked for ${activeBlock.reason}.`,
      )
    }

    const updated = await transaction.booking.update({
      where: { id: bookingId },
      data: {
        status: 'in_progress',
        actualStartAt: now,
      },
      include: staffBookingInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'booking.session_started',
      entityType: 'Booking',
      entityId: bookingId,
      details: {
        laneId: booking.laneId,
        actualStartAt: now.toISOString(),
      },
      ipAddress,
    })

    return updated
  })
}

export async function completeBookingSession({
  venueId,
  bookingId,
  actor,
  ipAddress,
  now = new Date(),
}: LifecycleBaseInput): Promise<FullBookingRecord> {
  return prisma.$transaction(async (transaction) => {
    const booking = await lockBooking(transaction, venueId, bookingId)

    if (booking.status === 'completed') {
      return booking
    }

    if (booking.status !== 'in_progress') {
      throw new BookingLifecycleError(
        'invalid_booking_status',
        409,
        `Only in-progress sessions can be completed; current status is "${booking.status}".`,
      )
    }

    await transaction.$queryRaw`
      SELECT "id"
      FROM "lanes"
      WHERE "id" = ${booking.laneId}
        AND "venueId" = ${venueId}
      FOR UPDATE
    `

    const venue = await transaction.venue.findUnique({
      where: { id: venueId },
      select: { cleanupDurationMinutes: true },
    })
    const cleanupMinutes = venue?.cleanupDurationMinutes ?? 5

    const cleaningStartAt = now
    const cleaningEndAt = new Date(
      now.getTime() + cleanupMinutes * 60_000,
    )

    // Lookup next booking on this lane that might overlap or follow this session
    // (do not ignore a booking simply because its scheduled start has already passed)
    const nextBooking = await transaction.booking.findFirst({
      where: {
        venueId,
        laneId: booking.laneId,
        id: { not: bookingId },
        status: {
          in: [
            'held',
            'pending_payment',
            'confirmed',
            'checked_in',
            'in_progress',
          ],
        },
        startAt: { lt: cleaningEndAt },
        blockEndAt: { gt: now },
      },
      orderBy: { startAt: 'asc' },
      select: { id: true, startAt: true },
    })

    const blockNote = `Session cleanup for booking ${bookingId}`
    const existingBlock = await transaction.laneBlock.findFirst({
      where: {
        venueId,
        laneId: booking.laneId,
        note: blockNote,
      },
      select: { id: true },
    })

    if (!existingBlock && cleaningEndAt > cleaningStartAt) {
      const block = await transaction.laneBlock.create({
        data: {
          venueId,
          laneId: booking.laneId,
          reason: 'cleaning',
          startAt: cleaningStartAt,
          endAt: cleaningEndAt,
          note: blockNote,
          createdByStaffId: actor.user.id,
        },
      })

      await writeAuditEvent(transaction, {
        venueId,
        actorStaffId: actor.user.id,
        actorRole: actor.user.role,
        action: 'lane.block_created',
        entityType: 'LaneBlock',
        entityId: block.id,
        details: {
          laneId: booking.laneId,
          reason: 'cleaning',
          startAt: cleaningStartAt.toISOString(),
          endAt: cleaningEndAt.toISOString(),
          bookingId,
          conflictWithBookingId: nextBooking?.id ?? null,
        },
        ipAddress,
      })
    }

    const updated = await transaction.booking.update({
      where: { id: bookingId },
      data: {
        status: 'completed',
        actualEndAt: now,
      },
      include: staffBookingInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'booking.session_completed',
      entityType: 'Booking',
      entityId: bookingId,
      details: {
        laneId: booking.laneId,
        actualEndAt: now.toISOString(),
      },
      ipAddress,
    })

    return updated
  })
}

interface CancelBookingInput extends LifecycleBaseInput {
  reason?: string | null
}

export async function cancelBooking({
  venueId,
  bookingId,
  actor,
  reason,
  ipAddress,
  now = new Date(),
}: CancelBookingInput): Promise<FullBookingRecord> {
  return prisma.$transaction(async (transaction) => {
    const booking = await lockBooking(transaction, venueId, bookingId)

    if (booking.status === 'cancelled') {
      return booking
    }

    if (booking.status !== 'confirmed' && booking.status !== 'checked_in') {
      throw new BookingLifecycleError(
        'invalid_booking_status',
        409,
        `Only confirmed or checked-in bookings can be cancelled; current status is "${booking.status}".`,
      )
    }

    const reservedReservations = await transaction.shoeReservation.findMany({
      where: {
        bookingId,
        status: 'reserved',
      },
      select: {
        id: true,
        shoeSize: true,
        quantity: true,
      },
    })

    for (const reservation of reservedReservations) {
      await transaction.shoeReservation.update({
        where: { id: reservation.id },
        data: { status: 'cancelled' },
      })

      await transaction.shoeInventory.updateMany({
        where: {
          venueId,
          size: reservation.shoeSize,
          reservedQuantity: { gte: reservation.quantity },
        },
        data: {
          reservedQuantity: { decrement: reservation.quantity },
        },
      })
    }

    await transaction.payment.updateMany({
      where: {
        bookingId,
        status: 'pending',
      },
      data: {
        status: 'cancelled',
        failureReason: 'booking_cancelled',
      },
    })

    const updated = await transaction.booking.update({
      where: { id: bookingId },
      data: { status: 'cancelled' },
      include: staffBookingInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'booking.cancelled',
      entityType: 'Booking',
      entityId: bookingId,
      details: {
        previousStatus: booking.status,
        reason: reason?.trim() || null,
        cancelledAt: now.toISOString(),
      },
      ipAddress,
    })

    return updated
  })
}

export async function markBookingNoShow({
  venueId,
  bookingId,
  actor,
  ipAddress,
  now = new Date(),
}: LifecycleBaseInput): Promise<FullBookingRecord> {
  return prisma.$transaction(async (transaction) => {
    const booking = await lockBooking(transaction, venueId, bookingId)

    if (booking.status === 'no_show') {
      return booking
    }

    if (booking.status !== 'confirmed') {
      throw new BookingLifecycleError(
        'invalid_booking_status',
        409,
        `Only confirmed bookings can be marked as no-show; current status is "${booking.status}".`,
      )
    }

    const gracePeriodEndMs = booking.startAt.getTime() + 10 * 60_000
    if (now.getTime() < gracePeriodEndMs) {
      throw new BookingLifecycleError(
        'no_show_grace_period_active',
        409,
        'The 10-minute grace period after scheduled start has not yet elapsed.',
      )
    }

    const reservedReservations = await transaction.shoeReservation.findMany({
      where: {
        bookingId,
        status: 'reserved',
      },
      select: {
        id: true,
        shoeSize: true,
        quantity: true,
      },
    })

    for (const reservation of reservedReservations) {
      await transaction.shoeReservation.update({
        where: { id: reservation.id },
        data: { status: 'cancelled' },
      })

      await transaction.shoeInventory.updateMany({
        where: {
          venueId,
          size: reservation.shoeSize,
          reservedQuantity: { gte: reservation.quantity },
        },
        data: {
          reservedQuantity: { decrement: reservation.quantity },
        },
      })
    }

    await transaction.payment.updateMany({
      where: {
        bookingId,
        status: 'pending',
      },
      data: {
        status: 'cancelled',
        failureReason: 'no_show',
      },
    })

    const updated = await transaction.booking.update({
      where: { id: bookingId },
      data: { status: 'no_show' },
      include: staffBookingInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'booking.marked_no_show',
      entityType: 'Booking',
      entityId: bookingId,
      details: {
        scheduledStartAt: booking.startAt.toISOString(),
        markedNoShowAt: now.toISOString(),
      },
      ipAddress,
    })

    return updated
  })
}

export async function issueBookingShoes({
  venueId,
  bookingId,
  actor,
  ipAddress,
  now = new Date(),
}: LifecycleBaseInput): Promise<FullBookingRecord> {
  return prisma.$transaction(async (transaction) => {
    const booking = await lockBooking(transaction, venueId, bookingId)

    if (
      booking.status !== 'confirmed' &&
      booking.status !== 'checked_in' &&
      booking.status !== 'in_progress'
    ) {
      throw new BookingLifecycleError(
        'invalid_booking_status',
        409,
        `Shoes can only be issued for confirmed, checked-in, or in-progress bookings; current status is "${booking.status}".`,
      )
    }

    const reserved = await transaction.shoeReservation.findMany({
      where: {
        bookingId,
        status: 'reserved',
      },
    })

    if (reserved.length === 0) {
      const alreadyCheckedOut = await transaction.shoeReservation.findFirst({
        where: { bookingId, status: 'checked_out' },
      })
      if (alreadyCheckedOut) {
        return booking
      }
      throw new BookingLifecycleError(
        'no_shoes_to_issue',
        409,
        'There are no reserved shoes to issue for this booking.',
      )
    }

    const issuedDetails: Array<{ size: string; quantity: number }> = []

    for (const res of reserved) {
      await transaction.shoeReservation.update({
        where: { id: res.id },
        data: { status: 'checked_out' },
      })

      const updatedInventory = await transaction.shoeInventory.updateMany({
        where: {
          venueId,
          size: res.shoeSize,
          reservedQuantity: { gte: res.quantity },
        },
        data: {
          reservedQuantity: { decrement: res.quantity },
          checkedOutQuantity: { increment: res.quantity },
        },
      })

      if (updatedInventory.count !== 1) {
        throw new Error(
          `Could not transition ${res.quantity} pair(s) of size ${res.shoeSize} from reserved to checked-out.`,
        )
      }

      issuedDetails.push({ size: res.shoeSize, quantity: res.quantity })
    }

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'shoes.issued',
      entityType: 'Booking',
      entityId: bookingId,
      details: {
        issuedShoes: issuedDetails,
        issuedAt: now.toISOString(),
      },
      ipAddress,
    })

    return transaction.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: staffBookingInclude,
    })
  })
}

export async function returnBookingShoes({
  venueId,
  bookingId,
  actor,
  ipAddress,
  now = new Date(),
}: LifecycleBaseInput): Promise<FullBookingRecord> {
  return prisma.$transaction(async (transaction) => {
    const booking = await lockBooking(transaction, venueId, bookingId)

    const checkedOut = await transaction.shoeReservation.findMany({
      where: {
        bookingId,
        status: 'checked_out',
      },
    })

    if (checkedOut.length === 0) {
      const alreadyReturned = await transaction.shoeReservation.findFirst({
        where: { bookingId, status: 'returned' },
      })
      if (alreadyReturned) {
        return booking
      }
      throw new BookingLifecycleError(
        'no_shoes_to_return',
        409,
        'There are no checked-out shoes to return for this booking.',
      )
    }

    const returnedDetails: Array<{ size: string; quantity: number }> = []

    for (const res of checkedOut) {
      await transaction.shoeReservation.update({
        where: { id: res.id },
        data: { status: 'returned' },
      })

      const updatedInventory = await transaction.shoeInventory.updateMany({
        where: {
          venueId,
          size: res.shoeSize,
          checkedOutQuantity: { gte: res.quantity },
        },
        data: {
          checkedOutQuantity: { decrement: res.quantity },
        },
      })

      if (updatedInventory.count !== 1) {
        throw new Error(
          `Could not return ${res.quantity} pair(s) of size ${res.shoeSize}.`,
        )
      }

      returnedDetails.push({ size: res.shoeSize, quantity: res.quantity })
    }

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'shoes.returned',
      entityType: 'Booking',
      entityId: bookingId,
      details: {
        returnedShoes: returnedDetails,
        returnedAt: now.toISOString(),
      },
      ipAddress,
    })

    return transaction.booking.findUniqueOrThrow({
      where: { id: bookingId },
      include: staffBookingInclude,
    })
  })
}

interface ListStaffBookingsFilter {
  venueId: string
  date?: string
  status?: BookingStatus
  limit?: number
  now?: Date
}

export async function listStaffBookings({
  venueId,
  date,
  status,
  limit = 50,
  now = new Date(),
}: ListStaffBookingsFilter): Promise<
  Array<FullBookingRecord & { laneIsBlocked: boolean }>
> {
  const where: Prisma.BookingWhereInput = {
    venueId,
    status: {
      not: 'held',
    },
  }

  if (status) {
    where.status = status
  }

  if (date) {
    const venue = await prisma.venue.findUnique({
      where: { id: venueId },
      select: { timezone: true },
    })

    if (venue) {
      const startOfDay = new Date(`${date}T00:00:00.000Z`)
      const endOfDay = new Date(`${date}T23:59:59.999Z`)
      where.startAt = {
        gte: startOfDay,
        lte: endOfDay,
      }
    }
  }

  const [bookings, activeBlocks] = await Promise.all([
    prisma.booking.findMany({
      where,
      include: staffBookingInclude,
      orderBy: {
        startAt: 'asc',
      },
      take: limit,
    }),
    prisma.laneBlock.findMany({
      where: {
        venueId,
        endedAt: null,
        startAt: { lte: now },
        endAt: { gt: now },
      },
      select: { laneId: true },
    }),
  ])

  const blockedLaneIds = new Set(activeBlocks.map((b) => b.laneId))

  return bookings.map((b) => ({
    ...b,
    laneIsBlocked: blockedLaneIds.has(b.laneId),
  }))
}
