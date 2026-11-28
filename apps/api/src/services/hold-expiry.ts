import { prisma } from '../db/prisma.js'

/**
 * Expires one held booking and releases its reserved shoes in one transaction.
 *
 * The conditional booking update makes repeated or concurrent calls safe: only
 * the request that actually transitions `held` to `expired` can release stock.
 */
export async function expireBookingHold(
  bookingId: string,
  now = new Date(),
): Promise<boolean> {
  return prisma.$transaction(async (transaction) => {
    const expiredBooking = await transaction.booking.updateMany({
      where: {
        id: bookingId,
        status: 'held',
        holdExpiresAt: {
          lte: now,
        },
      },
      data: {
        status: 'expired',
      },
    })

    if (expiredBooking.count === 0) {
      return false
    }

    await transaction.payment.updateMany({
      where: {
        bookingId,
        status: 'pending',
      },
      data: {
        status: 'cancelled',
        failureReason: 'hold_expired',
      },
    })

    const reservations = await transaction.shoeReservation.findMany({
      where: {
        bookingId,
        status: 'reserved',
      },
      select: {
        id: true,
        venueId: true,
        shoeSize: true,
        quantity: true,
      },
    })

    for (const reservation of reservations) {
      const expiredReservation = await transaction.shoeReservation.updateMany({
        where: {
          id: reservation.id,
          status: 'reserved',
        },
        data: {
          status: 'expired',
        },
      })

      if (expiredReservation.count === 0) {
        continue
      }

      const releasedInventory = await transaction.shoeInventory.updateMany({
        where: {
          venueId: reservation.venueId,
          size: reservation.shoeSize,
          reservedQuantity: {
            gte: reservation.quantity,
          },
        },
        data: {
          reservedQuantity: {
            decrement: reservation.quantity,
          },
        },
      })

      if (releasedInventory.count !== 1) {
        throw new Error(
          `Could not release ${reservation.quantity} reserved pair(s) of size ${reservation.shoeSize}.`,
        )
      }
    }

    return true
  })
}

/** Expires every held booking whose expiry time has passed. */
export async function expireHeldBookings(now = new Date()): Promise<number> {
  const expiredHolds = await prisma.booking.findMany({
    where: {
      status: 'held',
      holdExpiresAt: {
        lte: now,
      },
    },
    select: {
      id: true,
    },
    orderBy: {
      holdExpiresAt: 'asc',
    },
  })

  let expiredCount = 0

  for (const hold of expiredHolds) {
    if (await expireBookingHold(hold.id, now)) {
      expiredCount += 1
    }
  }

  return expiredCount
}
