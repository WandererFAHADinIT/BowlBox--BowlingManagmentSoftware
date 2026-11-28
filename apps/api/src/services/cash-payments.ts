import { randomUUID } from 'node:crypto'

import type { Payment } from '@prisma/client'
import {
  cashSettlementEligibleBookingStatuses,
  type BookingStatus,
} from '@bowlbox/shared'

import { writeAuditEvent } from '../audit/audit-events.js'
import type { AuthenticatedStaff } from '../auth/types.js'
import { prisma } from '../db/prisma.js'
import { getCashPaymentProvider } from '../payments/index.js'
import type {
  CashPaymentProvider,
  ProviderPaymentResult,
} from '../payments/payment-provider.js'
import { bookingInclude, type BookingRecord } from './bookings.js'
import { paymentInclude, type PaymentRecord } from './payments.js'

export type CashPaymentErrorCode =
  | 'booking_not_found'
  | 'booking_already_paid'
  | 'cash_payment_not_supported'
  | 'booking_not_cash_payable'
  | 'cash_payment_pending'
  | 'cash_payment_failed'
  | 'no_pending_payment'

export class CashPaymentError extends Error {
  constructor(
    readonly code: CashPaymentErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message)
    this.name = 'CashPaymentError'
  }
}

export type CashCollectableWalkIn = BookingRecord & {
  payments: Payment[]
}

const eligibleStatuses = new Set<BookingStatus>(
  cashSettlementEligibleBookingStatuses,
)

function isProviderResultMatch(
  providerReference: string,
  amountMinor: number,
  currency: string,
  result: ProviderPaymentResult,
): boolean {
  return (
    result.providerReference === providerReference &&
    result.status === 'succeeded' &&
    result.amountMinor === amountMinor &&
    result.currency === currency
  )
}

function cashPaymentFailed(): CashPaymentError {
  return new CashPaymentError(
    'cash_payment_failed',
    502,
    'The cash payment could not be recorded.',
  )
}

export async function listCashCollectableWalkIns(
  venueId: string,
): Promise<CashCollectableWalkIn[]> {
  return prisma.booking.findMany({
    where: {
      venueId,
      source: 'walk_in',
      status: {
        in: [...cashSettlementEligibleBookingStatuses],
      },
    },
    include: {
      ...bookingInclude,
      payments: {
        where: {
          status: {
            in: ['pending', 'succeeded'],
          },
        },
        orderBy: {
          createdAt: 'desc',
        },
        take: 2,
      },
    },
    orderBy: [
      {
        startAt: 'desc',
      },
      {
        createdAt: 'desc',
      },
    ],
    take: 50,
  })
}

interface CollectCashPaymentInput {
  venueId: string
  bookingId: string
  actor: AuthenticatedStaff
  ipAddress?: string | null
  now?: Date
  provider?: CashPaymentProvider
}

export async function collectCashPayment({
  venueId,
  bookingId,
  actor,
  ipAddress,
  now = new Date(),
  provider: providerOverride,
}: CollectCashPaymentInput): Promise<PaymentRecord> {
  const provider = providerOverride ?? getCashPaymentProvider()
  const paymentId = randomUUID()
  const providerReference = provider.createReference(paymentId)

  return prisma.$transaction(async (transaction) => {
    const lockedRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "bookings"
      WHERE "id" = ${bookingId}::uuid
      FOR UPDATE
    `

    if (lockedRows.length === 0) {
      throw new CashPaymentError(
        'booking_not_found',
        404,
        'The booking does not exist.',
      )
    }

    const booking = await transaction.booking.findUnique({
      where: {
        id: bookingId,
      },
      include: {
        venue: true,
      },
    })

    if (!booking || booking.venueId !== venueId) {
      throw new CashPaymentError(
        'booking_not_found',
        404,
        'The booking does not exist.',
      )
    }

    if (booking.source !== 'walk_in') {
      throw new CashPaymentError(
        'cash_payment_not_supported',
        409,
        'Cash settlement is only available for walk-in bookings.',
      )
    }

    if (!eligibleStatuses.has(booking.status)) {
      throw new CashPaymentError(
        'booking_not_cash_payable',
        409,
        'This booking is not eligible for cash collection.',
      )
    }

    const succeededPayment = await transaction.payment.findFirst({
      where: {
        bookingId,
        status: 'succeeded',
      },
      include: paymentInclude,
    })

    if (succeededPayment) {
      if (succeededPayment.provider !== 'cash') {
        throw new CashPaymentError(
          'booking_already_paid',
          409,
          'This booking has already been paid online.',
        )
      }

      return succeededPayment
    }

    const pendingPayment = await transaction.payment.findFirst({
      where: {
        bookingId,
        status: 'pending',
      },
      select: {
        id: true,
      },
    })

    if (pendingPayment) {
      throw new CashPaymentError(
        'cash_payment_pending',
        409,
        'This booking already has a pending payment.',
      )
    }

    let providerResult: ProviderPaymentResult

    try {
      providerResult = await provider.collectPayment({
        providerReference,
        amountMinor: booking.snapshotTotalMinor,
        currency: booking.snapshotCurrency,
      })
    } catch {
      throw cashPaymentFailed()
    }

    if (
      !isProviderResultMatch(
        providerReference,
        booking.snapshotTotalMinor,
        booking.snapshotCurrency,
        providerResult,
      )
    ) {
      throw cashPaymentFailed()
    }

    const paidAt = new Date(Math.max(now.getTime(), Date.now()))
    const payment = await transaction.payment.create({
      data: {
        id: paymentId,
        bookingId,
        amountMinor: booking.snapshotTotalMinor,
        currency: booking.snapshotCurrency,
        status: 'succeeded',
        provider: provider.name,
        providerReference,
        paidAt,
      },
      include: paymentInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'payment.cash_collected',
      entityType: 'Payment',
      entityId: payment.id,
      details: {
        bookingId,
        amountMinor: payment.amountMinor,
        currency: payment.currency,
        provider: payment.provider,
        method: 'cash',
        staffId: actor.user.id,
        collectedAt: paidAt.toISOString(),
      },
      ipAddress,
    })

    return payment
  })
}

interface CancelPendingWalkInPaymentInput {
  venueId: string
  bookingId: string
  actor: AuthenticatedStaff
  ipAddress?: string | null
  now?: Date
}

export async function cancelPendingWalkInPayment({
  venueId,
  bookingId,
  actor,
  ipAddress,
  now = new Date(),
}: CancelPendingWalkInPaymentInput): Promise<PaymentRecord> {
  return prisma.$transaction(async (transaction) => {
    const lockedRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "bookings"
      WHERE "id" = ${bookingId}::uuid
      FOR UPDATE
    `

    if (lockedRows.length === 0) {
      throw new CashPaymentError(
        'booking_not_found',
        404,
        'The booking does not exist.',
      )
    }

    const booking = await transaction.booking.findUnique({
      where: {
        id: bookingId,
      },
      include: {
        venue: true,
      },
    })

    if (!booking || booking.venueId !== venueId) {
      throw new CashPaymentError(
        'booking_not_found',
        404,
        'The booking does not exist.',
      )
    }

    if (booking.source !== 'walk_in') {
      throw new CashPaymentError(
        'cash_payment_not_supported',
        409,
        'Staff payment cancellation is only available for walk-in bookings.',
      )
    }

    const succeededPayment = await transaction.payment.findFirst({
      where: {
        bookingId,
        status: 'succeeded',
      },
      include: paymentInclude,
    })

    if (succeededPayment) {
      throw new CashPaymentError(
        'booking_already_paid',
        409,
        'This booking has already been paid.',
      )
    }

    const pendingPayment = await transaction.payment.findFirst({
      where: {
        bookingId,
        status: 'pending',
      },
      include: paymentInclude,
    })

    if (!pendingPayment) {
      const staffCancelledPayment = await transaction.payment.findFirst({
        where: {
          bookingId,
          status: 'cancelled',
          failureReason: 'staff_cancelled',
        },
        orderBy: {
          updatedAt: 'desc',
        },
        include: paymentInclude,
      })

      if (staffCancelledPayment) {
        return staffCancelledPayment
      }

      throw new CashPaymentError(
        'no_pending_payment',
        409,
        'There is no pending payment to cancel for this booking.',
      )
    }

    const cancelledAt = new Date(Math.max(now.getTime(), Date.now()))

    await transaction.payment.updateMany({
      where: {
        id: pendingPayment.id,
        status: 'pending',
      },
      data: {
        status: 'cancelled',
        failureReason: 'staff_cancelled',
      },
    })

    const cancelledRecord = await transaction.payment.findUniqueOrThrow({
      where: {
        id: pendingPayment.id,
      },
      include: paymentInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'payment.staff_cancelled',
      entityType: 'Payment',
      entityId: cancelledRecord.id,
      details: {
        bookingId,
        amountMinor: cancelledRecord.amountMinor,
        currency: cancelledRecord.currency,
        provider: cancelledRecord.provider,
        method: 'online',
        source: 'walk_in',
        staffId: actor.user.id,
        cancelledAt: cancelledAt.toISOString(),
      },
      ipAddress,
    })

    return cancelledRecord
  })
}
