import type { Prisma } from '@prisma/client'
import type {
  BookingHoldRequest,
  BookingSource,
  BookingStartMode,
  BookingStartTime,
  LaneBlockReason,
  ShoeSelection,
  VenueSettings,
} from '@bowlbox/shared'

import { writeAuditEvent } from '../audit/audit-events.js'
import type { AuthenticatedStaff } from '../auth/types.js'
import { prisma } from '../db/prisma.js'
import { createBookingPriceSnapshot } from './pricing.js'

export class InsufficientShoeInventoryError extends Error {
  constructor(
    readonly size: string,
    readonly requestedQuantity: number,
  ) {
    super(
      `Insufficient shoe inventory for size ${size}; ${requestedQuantity} pair(s) requested.`,
    )
    this.name = 'InsufficientShoeInventoryError'
  }
}

export class LaneNotBookableError extends Error {
  constructor(readonly status: 'inactive' | 'maintenance' | 'missing') {
    super(`The lane is not bookable (${status}).`)
    this.name = 'LaneNotBookableError'
  }
}

export class LaneBlockConflictError extends Error {
  constructor(
    readonly blockId: string,
    readonly reason: LaneBlockReason,
  ) {
    super(`The lane is blocked for ${reason} during the requested time.`)
    this.name = 'LaneBlockConflictError'
  }
}

export const bookingInclude = {
  venue: true,
  lane: true,
  shoeReservations: {
    orderBy: {
      shoeSize: 'asc',
    },
  },
} satisfies Prisma.BookingInclude

export type BookingRecord = Prisma.BookingGetPayload<{
  include: typeof bookingInclude
}>

interface BookingCustomerInput {
  firstName: string
  lastName: string
  email?: string | null
  phone?: string | null
}

interface CreateBookingRecordInput {
  venue: VenueSettings
  laneId: string
  customer: BookingCustomerInput
  start: BookingStartTime
  partySize: number
  shoeSelections: readonly ShoeSelection[]
  status: 'held' | 'confirmed'
  source: BookingSource
  startMode: BookingStartMode
  holdExpiresAt: Date | null
  createdByStaffId?: string | null
  staffNote?: string | null
  audit?: {
    actor: AuthenticatedStaff
    ipAddress?: string | null
  }
}

async function createBookingRecord({
  venue,
  laneId,
  customer,
  start,
  partySize,
  shoeSelections,
  status,
  source,
  startMode,
  holdExpiresAt,
  createdByStaffId,
  staffNote,
  audit,
}: CreateBookingRecordInput): Promise<BookingRecord> {
  const sortedShoeSelections = [...shoeSelections].sort((left, right) =>
    left.size.localeCompare(right.size, undefined, { numeric: true }),
  )
  const snapshot = createBookingPriceSnapshot(venue, sortedShoeSelections)
  const email = customer.email?.trim() || null
  const phone = customer.phone?.trim() || null

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await prisma.$transaction(async (transaction) => {
        const laneRows = await transaction.$queryRaw<
          Array<{ id: string; number: number; status: string }>
        >`
          SELECT "id", "number", "status"::text AS "status"
          FROM "lanes"
          WHERE "id" = ${laneId}
            AND "venueId" = ${venue.id}
          FOR UPDATE
        `
        const lockedLane = laneRows[0]

        if (!lockedLane) {
          throw new LaneNotBookableError('missing')
        }

        if (
          lockedLane.status === 'inactive' ||
          lockedLane.status === 'maintenance'
        ) {
          throw new LaneNotBookableError(lockedLane.status)
        }

        const blockConflict = await transaction.laneBlock.findFirst({
          where: {
            venueId: venue.id,
            laneId,
            endedAt: null,
            startAt: {
              lt: new Date(start.cleanupEndTime),
            },
            endAt: {
              gt: new Date(start.startTime),
            },
          },
          select: {
            id: true,
            reason: true,
          },
        })

        if (blockConflict) {
          throw new LaneBlockConflictError(
            blockConflict.id,
            blockConflict.reason,
          )
        }

        const booking = await transaction.booking.create({
          data: {
            venueId: venue.id,
            laneId,
            firstName: customer.firstName,
            lastName: customer.lastName,
            email,
            phone,
            startAt: new Date(start.startTime),
            playEndAt: new Date(start.endTime),
            blockEndAt: new Date(start.cleanupEndTime),
            partySize,
            status,
            source,
            startMode,
            createdByStaffId: createdByStaffId ?? null,
            staffNote: staffNote ?? null,
            holdExpiresAt,
            snapshotCurrency: snapshot.currency,
            snapshotLanePriceMinor: snapshot.lanePriceMinor,
            snapshotLaneSubtotalMinor: snapshot.laneSubtotalMinor,
            snapshotShoeRentalUnitPriceMinor:
              snapshot.shoeRentalUnitPriceMinor,
            snapshotShoeRentalQuantity: snapshot.shoeRentalQuantity,
            snapshotShoeRentalSubtotalMinor:
              snapshot.shoeRentalSubtotalMinor,
            snapshotTotalMinor: snapshot.totalMinor,
          },
        })

        for (const selection of sortedShoeSelections) {
          const reserved = await transaction.$executeRaw`
            UPDATE "shoe_inventories"
            SET "reservedQuantity" = "reservedQuantity" + ${selection.quantity},
                "updatedAt" = CURRENT_TIMESTAMP
            WHERE "venueId" = ${venue.id}
              AND "size" = ${selection.size}
              AND "totalQuantity"
                  - "reservedQuantity"
                  - "checkedOutQuantity"
                  - "damagedQuantity" >= ${selection.quantity}
          `

          if (reserved === 0) {
            throw new InsufficientShoeInventoryError(
              selection.size,
              selection.quantity,
            )
          }

          await transaction.shoeReservation.create({
            data: {
              bookingId: booking.id,
              venueId: venue.id,
              shoeSize: selection.size,
              quantity: selection.quantity,
              status: 'reserved',
              expiresAt: holdExpiresAt,
            },
          })
        }

        if (audit) {
          await writeAuditEvent(transaction, {
            venueId: venue.id,
            actorStaffId: audit.actor.user.id,
            actorRole: audit.actor.user.role,
            action: 'booking.walk_in_created',
            entityType: 'Booking',
            entityId: booking.id,
            details: {
              laneId,
              laneNumber: lockedLane.number,
              source,
              startMode,
              status,
              startAt: booking.startAt.toISOString(),
              playEndAt: booking.playEndAt.toISOString(),
              blockEndAt: booking.blockEndAt.toISOString(),
              partySize,
              totalMinor: snapshot.totalMinor,
            },
            ipAddress: audit.ipAddress,
          })
        }

        return transaction.booking.findUniqueOrThrow({
          where: {
            id: booking.id,
          },
          include: bookingInclude,
        })
      })
    } catch (error) {
      if (attempt < 2 && isTransactionDeadlockError(error)) {
        await new Promise((resolve) =>
          setTimeout(resolve, 25 * (attempt + 1)),
        )
        continue
      }

      throw error
    }
  }
}

interface CreateBookingHoldInput {
  request: BookingHoldRequest
  venue: VenueSettings
  start: BookingStartTime
  now?: Date
}

export async function createBookingHold({
  request,
  venue,
  start,
  now = new Date(),
}: CreateBookingHoldInput): Promise<BookingRecord> {
  return createBookingRecord({
    venue,
    laneId: request.laneId,
    customer: request.customer,
    start,
    partySize: request.partySize,
    shoeSelections: request.shoeSelections,
    status: 'held',
    source: 'online',
    startMode: 'scheduled',
    holdExpiresAt: new Date(
      now.getTime() + venue.holdDurationMinutes * 60_000,
    ),
  })
}

interface CreateWalkInBookingInput {
  venue: VenueSettings
  laneId: string
  customer: BookingCustomerInput
  start: BookingStartTime
  partySize: number
  shoeSelections: readonly ShoeSelection[]
  startMode: BookingStartMode
  staffNote?: string | null
  actor: AuthenticatedStaff
  ipAddress?: string | null
}

export async function createWalkInBooking({
  venue,
  laneId,
  customer,
  start,
  partySize,
  shoeSelections,
  startMode,
  staffNote,
  actor,
  ipAddress,
}: CreateWalkInBookingInput): Promise<BookingRecord> {
  return createBookingRecord({
    venue,
    laneId,
    customer,
    start,
    partySize,
    shoeSelections,
    status: 'confirmed',
    source: 'walk_in',
    startMode,
    holdExpiresAt: null,
    createdByStaffId: actor.user.id,
    staffNote: staffNote?.trim() || null,
    audit: {
      actor,
      ipAddress,
    },
  })
}

export async function findBookingById(bookingId: string): Promise<BookingRecord | null> {
  return prisma.booking.findUnique({
    where: {
      id: bookingId,
    },
    include: bookingInclude,
  })
}

/**
 * PostgreSQL can abort one of two truly concurrent inserts with a deadlock
 * instead of the exclusion violation. Retrying lets the winner commit so the
 * loser sees the deterministic lane conflict.
 */
function isTransactionDeadlockError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.message.includes('40P01') ||
      error.message.includes('deadlock detected'))
  )
}

/** Detects the PostgreSQL exclusion-constraint error for overlapping lanes. */
export function isLaneOverlapError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false
  }

  const meta =
    'meta' in error && error.meta !== undefined
      ? JSON.stringify(error.meta)
      : ''

  return (
    error.message.includes('23P01') ||
    error.message.includes('bookings_lane_no_overlap') ||
    meta.includes('23P01') ||
    meta.includes('bookings_lane_no_overlap')
  )
}
