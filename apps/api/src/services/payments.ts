import { randomUUID } from 'node:crypto'

import { Prisma, type Payment } from '@prisma/client'
import {
  walkInPaymentEligibleBookingStatuses,
  type BookingStatus,
  type SimulatedPaymentOutcome,
} from '@bowlbox/shared'

import { writeAuditEvent } from '../audit/audit-events.js'
import { prisma } from '../db/prisma.js'
import {
  getPaymentProvider,
  getSimulatedPaymentProvider,
} from '../payments/index.js'
import type { ProviderPaymentResult } from '../payments/payment-provider.js'
import { expireHeldBookings } from './hold-expiry.js'

export const paymentInclude = {
  booking: {
    include: {
      venue: true,
    },
  },
} satisfies Prisma.PaymentInclude

export type PaymentRecord = Prisma.PaymentGetPayload<{
  include: typeof paymentInclude
}>

export type PaymentFlowErrorCode =
  | 'booking_not_found'
  | 'payment_not_found'
  | 'booking_already_confirmed'
  | 'booking_already_paid'
  | 'booking_not_checkoutable'
  | 'booking_not_online_payable'
  | 'hold_expired'
  | 'booking_not_confirmable'
  | 'payment_already_final'
  | 'payment_access_denied'
  | 'payment_amount_mismatch'
  | 'payment_currency_mismatch'
  | 'payment_provider_error'
  | 'walk_in_payment_not_supported'

export class PaymentFlowError extends Error {
  constructor(
    readonly code: PaymentFlowErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message)
    this.name = 'PaymentFlowError'
  }
}

const walkInPaymentEligibleStatuses = new Set<BookingStatus>(
  walkInPaymentEligibleBookingStatuses,
)

async function lockBookingRow(
  transaction: Prisma.TransactionClient,
  bookingId: string,
): Promise<void> {
  const rows = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "bookings"
    WHERE "id" = ${bookingId}::uuid
    FOR UPDATE
  `

  if (rows.length === 0) {
    throw new PaymentFlowError(
      'booking_not_found',
      404,
      'The booking does not exist.',
    )
  }
}

function isProviderResultMatch(
  payment: Payment,
  result: ProviderPaymentResult,
): boolean {
  return (
    result.providerReference === payment.providerReference &&
    result.amountMinor === payment.amountMinor &&
    result.currency === payment.currency
  )
}

function finalPaymentResult(
  payment: PaymentRecord,
  outcome: SimulatedPaymentOutcome,
): PaymentRecord {
  if (payment.status === 'succeeded') {
    return payment
  }

  if (outcome === 'succeed') {
    if (payment.booking.status === 'expired') {
      throw new PaymentFlowError(
        'hold_expired',
        409,
        'The booking hold has expired and cannot be confirmed.',
      )
    }

    throw new PaymentFlowError(
      'payment_already_final',
      409,
      'The payment is already finalized and cannot be completed.',
    )
  }

  return payment
}

interface PaymentCompletionAccess {
  walkInBookingId?: string
  ipAddress?: string | null
}

function assertPaymentAccess(
  payment: PaymentRecord,
  access: PaymentCompletionAccess,
): void {
  if (payment.booking.source === 'walk_in') {
    if (access.walkInBookingId !== payment.bookingId) {
      throw new PaymentFlowError(
        'payment_access_denied',
        403,
        'A valid walk-in payment link is required.',
      )
    }

    return
  }

  if (access.walkInBookingId !== undefined) {
    throw new PaymentFlowError(
      'payment_access_denied',
      403,
      'The payment link does not match this payment.',
    )
  }
}

async function failPendingPayment(
  paymentId: string,
  failureReason: string,
): Promise<void> {
  await prisma.payment.updateMany({
    where: {
      id: paymentId,
      status: 'pending',
    },
    data: {
      status: 'failed',
      failureReason,
    },
  })
}

async function failPendingPaymentInTransaction(
  transaction: Prisma.TransactionClient,
  paymentId: string,
  failureReason: string,
): Promise<void> {
  await transaction.payment.updateMany({
    where: {
      id: paymentId,
      status: 'pending',
    },
    data: {
      status: 'failed',
      failureReason,
    },
  })
}

function providerErrorMessage(): PaymentFlowError {
  return new PaymentFlowError(
    'payment_provider_error',
    502,
    'The payment provider could not process the request.',
  )
}

type CheckoutFlow = 'online' | 'walk_in'

async function initiatePaymentForBooking(
  bookingId: string,
  flow: CheckoutFlow,
  now: Date,
  ipAddress?: string | null,
): Promise<PaymentRecord> {
  if (flow === 'online') {
    await expireHeldBookings(now)
  }

  const provider = getPaymentProvider()
  const paymentId = randomUUID()
  const providerReference = provider.createReference(paymentId)

  const checkout = await prisma.$transaction(async (transaction) => {
    await lockBookingRow(transaction, bookingId)

    const booking = await transaction.booking.findUnique({
      where: {
        id: bookingId,
      },
      include: {
        venue: true,
      },
    })

    if (!booking) {
      throw new PaymentFlowError(
        'booking_not_found',
        404,
        'The booking does not exist.',
      )
    }

    if (flow === 'walk_in') {
      if (booking.source !== 'walk_in') {
        throw new PaymentFlowError(
          'walk_in_payment_not_supported',
          409,
          'Online payment links are only available for walk-in bookings.',
        )
      }

      if (!walkInPaymentEligibleStatuses.has(booking.status)) {
        throw new PaymentFlowError(
          'booking_not_online_payable',
          409,
          'This booking is not eligible for online payment.',
        )
      }
    } else {
      if (booking.status === 'confirmed') {
        throw new PaymentFlowError(
          'booking_already_confirmed',
          409,
          'The booking is already confirmed.',
        )
      }

      if (booking.status === 'expired') {
        throw new PaymentFlowError(
          'hold_expired',
          409,
          'The booking hold has expired.',
        )
      }

      if (booking.status !== 'held') {
        throw new PaymentFlowError(
          'booking_not_checkoutable',
          409,
          'The booking is not awaiting payment.',
        )
      }

      const checkoutTime = new Date(Math.max(now.getTime(), Date.now()))

      if (
        !booking.holdExpiresAt ||
        booking.holdExpiresAt.getTime() <= checkoutTime.getTime()
      ) {
        throw new PaymentFlowError(
          'hold_expired',
          409,
          'The booking hold has expired.',
        )
      }
    }

    const succeededPayment = await transaction.payment.findFirst({
      where: {
        bookingId,
        status: 'succeeded',
      },
      select: {
        id: true,
      },
    })

    if (succeededPayment) {
      if (flow === 'walk_in') {
        throw new PaymentFlowError(
          'booking_already_paid',
          409,
          'The booking has already been paid.',
        )
      }

      throw new PaymentFlowError(
        'booking_already_confirmed',
        409,
        'The booking is already confirmed.',
      )
    }

    const existingPendingPayment = await transaction.payment.findFirst({
      where: {
        bookingId,
        status: 'pending',
      },
      include: paymentInclude,
    })

    if (existingPendingPayment) {
      return {
        payment: existingPendingPayment,
        created: false as const,
      }
    }

    const payment = await transaction.payment.create({
      data: {
        id: paymentId,
        bookingId,
        amountMinor: booking.snapshotTotalMinor,
        currency: booking.snapshotCurrency,
        status: 'pending',
        provider: provider.name,
        providerReference,
      },
      include: paymentInclude,
    })

    if (flow === 'walk_in') {
      await writeAuditEvent(transaction, {
        venueId: booking.venueId,
        action: 'payment.walk_in_online_initiated',
        entityType: 'Payment',
        entityId: payment.id,
        details: {
          bookingId,
          amountMinor: payment.amountMinor,
          currency: payment.currency,
          provider: payment.provider,
          method: 'online',
          source: 'walk_in',
        },
        ipAddress: ipAddress ?? null,
      })
    }

    return {
      payment,
      created: true as const,
    }
  })

  if (!checkout.created) {
    return checkout.payment
  }

  try {
    const result = await provider.initiatePayment({
      providerReference,
      amountMinor: checkout.payment.amountMinor,
      currency: checkout.payment.currency,
    })

    if (
      result.status !== 'pending' ||
      !isProviderResultMatch(checkout.payment, result)
    ) {
      throw new Error('The payment provider returned an unexpected result.')
    }
  } catch {
    await failPendingPayment(paymentId, 'provider_initiation_failed')
    if (flow === 'walk_in') {
      await writeAuditEvent(prisma, {
        venueId: checkout.payment.booking.venueId,
        action: 'payment.initiation_failed',
        entityType: 'Payment',
        entityId: paymentId,
        details: {
          bookingId,
          amountMinor: checkout.payment.amountMinor,
          currency: checkout.payment.currency,
          provider: checkout.payment.provider,
          method: 'online',
          source: 'walk_in',
          failureReason: 'provider_initiation_failed',
        },
        ipAddress: ipAddress ?? null,
      })
    }
    throw providerErrorMessage()
  }

  return checkout.payment
}

export async function initiateCheckout(
  bookingId: string,
  now = new Date(),
): Promise<PaymentRecord> {
  return initiatePaymentForBooking(bookingId, 'online', now)
}

export async function initiateWalkInCheckout(
  bookingId: string,
  now = new Date(),
  ipAddress?: string | null,
): Promise<PaymentRecord> {
  return initiatePaymentForBooking(bookingId, 'walk_in', now, ipAddress)
}

export async function getPaymentById(
  paymentId: string,
  now = new Date(),
): Promise<PaymentRecord> {
  await expireHeldBookings(now)

  const payment = await prisma.payment.findUnique({
    where: {
      id: paymentId,
    },
    include: paymentInclude,
  })

  if (!payment) {
    throw new PaymentFlowError(
      'payment_not_found',
      404,
      'The payment does not exist.',
    )
  }

  return payment
}

export async function completeSimulatedPayment(
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
  now = new Date(),
): Promise<PaymentRecord> {
  return completePaymentWithAccess(paymentId, outcome, {}, now)
}

export async function completeWalkInSimulatedPayment(
  paymentId: string,
  bookingId: string,
  outcome: SimulatedPaymentOutcome,
  now = new Date(),
  ipAddress?: string | null,
): Promise<PaymentRecord> {
  return completePaymentWithAccess(
    paymentId,
    outcome,
    {
      walkInBookingId: bookingId,
      ipAddress,
    },
    now,
  )
}

async function completePaymentWithAccess(
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
  access: PaymentCompletionAccess,
  now: Date,
): Promise<PaymentRecord> {
  if (access.walkInBookingId === undefined) {
    await expireHeldBookings(now)
  }

  const payment = await prisma.payment.findUnique({
    where: {
      id: paymentId,
    },
    include: paymentInclude,
  })

  if (!payment) {
    throw new PaymentFlowError(
      'payment_not_found',
      404,
      'The payment does not exist.',
    )
  }

  assertPaymentAccess(payment, access)

  if (payment.status !== 'pending') {
    return finalPaymentResult(payment, outcome)
  }

  if (payment.amountMinor !== payment.booking.snapshotTotalMinor) {
    await failPendingPayment(paymentId, 'payment_amount_mismatch')
    throw new PaymentFlowError(
      'payment_amount_mismatch',
      409,
      'The payment amount does not match the booking price snapshot.',
    )
  }

  if (payment.currency !== payment.booking.snapshotCurrency) {
    await failPendingPayment(paymentId, 'payment_currency_mismatch')
    throw new PaymentFlowError(
      'payment_currency_mismatch',
      409,
      'The payment currency does not match the booking price snapshot.',
    )
  }

  const provider = getSimulatedPaymentProvider()
  let providerResult: ProviderPaymentResult

  try {
    providerResult = await provider.completePayment({
      providerReference: payment.providerReference,
      amountMinor: payment.amountMinor,
      currency: payment.currency,
      outcome,
    })
  } catch {
    await failPendingPayment(paymentId, 'provider_completion_failed')
    throw providerErrorMessage()
  }

  const expectedStatus =
    outcome === 'succeed'
      ? 'succeeded'
      : outcome === 'fail'
        ? 'failed'
        : 'cancelled'

  if (
    providerResult.status !== expectedStatus ||
    !isProviderResultMatch(payment, providerResult)
  ) {
    await failPendingPayment(paymentId, 'provider_result_mismatch')
    throw providerErrorMessage()
  }

  if (outcome !== 'succeed') {
    return prisma.$transaction(async (transaction) => {
      const currentPayment = await transaction.payment.findUnique({
        where: {
          id: paymentId,
        },
        include: paymentInclude,
      })

      if (!currentPayment) {
        throw new PaymentFlowError(
          'payment_not_found',
          404,
          'The payment does not exist.',
        )
      }

      if (currentPayment.status !== 'pending') {
        return currentPayment
      }

      const failureReason =
        providerResult.failureReason ??
        (outcome === 'fail'
          ? 'simulated_failure'
          : 'simulated_cancellation')
      const updated = await transaction.payment.updateMany({
        where: {
          id: paymentId,
          status: 'pending',
        },
        data: {
          status: expectedStatus,
          failureReason,
        },
      })

      const updatedPayment =
        await transaction.payment.findUniqueOrThrow({
          where: {
            id: paymentId,
          },
          include: paymentInclude,
        })

      if (
        updated.count === 1 &&
        currentPayment.booking.source === 'walk_in'
      ) {
        await writeAuditEvent(transaction, {
          venueId: currentPayment.booking.venueId,
          action: 'payment.walk_in_online_failed',
          entityType: 'Payment',
          entityId: currentPayment.id,
          details: {
            bookingId: currentPayment.bookingId,
            amountMinor: currentPayment.amountMinor,
            currency: currentPayment.currency,
            provider: currentPayment.provider,
            method: 'online',
            source: 'walk_in',
            status: expectedStatus,
            failureReason,
          },
          ipAddress: access.ipAddress ?? null,
        })
      }

      return updatedPayment
    })
  }

  const confirmation = await prisma.$transaction(async (transaction) => {
    const confirmationTime = new Date(
      Math.max(now.getTime(), Date.now()),
    )
    await lockBookingRow(transaction, payment.bookingId)

    const currentPayment = await transaction.payment.findUnique({
      where: {
        id: paymentId,
      },
      include: paymentInclude,
    })

    if (!currentPayment) {
      throw new PaymentFlowError(
        'payment_not_found',
        404,
        'The payment does not exist.',
      )
    }

    if (currentPayment.status === 'succeeded') {
      return {
        kind: 'completed' as const,
        payment: currentPayment,
      }
    }

    if (currentPayment.status !== 'pending') {
      return {
        kind: 'conflict' as const,
        code: 'payment_already_final' as const,
      }
    }

    const currentBooking = currentPayment.booking
    const isWalkIn = currentBooking.source === 'walk_in'

    if (isWalkIn) {
      if (!walkInPaymentEligibleStatuses.has(currentBooking.status)) {
        await failPendingPaymentInTransaction(
          transaction,
          paymentId,
          'booking_not_online_payable',
        )

        return {
          kind: 'conflict' as const,
          code: 'booking_not_online_payable' as const,
        }
      }
    } else {
      if (currentBooking.status === 'confirmed') {
        await failPendingPaymentInTransaction(
          transaction,
          paymentId,
          'booking_already_confirmed',
        )

        return {
          kind: 'conflict' as const,
          code: 'booking_already_confirmed' as const,
        }
      }

      if (
        currentBooking.status !== 'held' ||
        !currentBooking.holdExpiresAt ||
        currentBooking.holdExpiresAt.getTime() <=
          confirmationTime.getTime()
      ) {
        const code =
          currentBooking.status === 'expired'
            ? ('hold_expired' as const)
            : ('booking_not_confirmable' as const)

        await failPendingPaymentInTransaction(
          transaction,
          paymentId,
          code,
        )

        return {
          kind: 'conflict' as const,
          code,
        }
      }

      const confirmedBooking = await transaction.booking.updateMany({
        where: {
          id: currentBooking.id,
          status: 'held',
          holdExpiresAt: {
            gt: confirmationTime,
          },
        },
        data: {
          status: 'confirmed',
        },
      })

      if (confirmedBooking.count === 0) {
        const latestPayment = await transaction.payment.findUnique({
          where: {
            id: paymentId,
          },
          include: paymentInclude,
        })

        if (latestPayment?.status === 'succeeded') {
          return {
            kind: 'completed' as const,
            payment: latestPayment,
          }
        }

        const latestBooking = await transaction.booking.findUnique({
          where: {
            id: currentBooking.id,
          },
          select: {
            status: true,
          },
        })

        const code =
          latestBooking?.status === 'expired'
            ? ('hold_expired' as const)
            : ('booking_not_confirmable' as const)

        await failPendingPaymentInTransaction(
          transaction,
          paymentId,
          code,
        )

        return {
          kind: 'conflict' as const,
          code,
        }
      }
    }

    const succeededPayment = await transaction.payment.updateMany({
      where: {
        id: paymentId,
        status: 'pending',
      },
      data: {
        status: 'succeeded',
        paidAt: confirmationTime,
        failureReason: null,
      },
    })

    if (succeededPayment.count === 0) {
      const latestPayment =
        await transaction.payment.findUniqueOrThrow({
          where: {
            id: paymentId,
          },
          include: paymentInclude,
        })

      if (latestPayment.status === 'succeeded') {
        return {
          kind: 'completed' as const,
          payment: latestPayment,
        }
      }

      throw new PaymentFlowError(
        'payment_already_final',
        409,
        'The payment is already finalized and cannot be completed.',
      )
    }

    const completedPayment =
      await transaction.payment.findUniqueOrThrow({
        where: {
          id: paymentId,
        },
        include: paymentInclude,
      })

    if (isWalkIn) {
      await writeAuditEvent(transaction, {
        venueId: currentBooking.venueId,
        action: 'payment.walk_in_online_succeeded',
        entityType: 'Payment',
        entityId: completedPayment.id,
        details: {
          bookingId: completedPayment.bookingId,
          amountMinor: completedPayment.amountMinor,
          currency: completedPayment.currency,
          provider: completedPayment.provider,
          method: 'online',
          source: 'walk_in',
          paidAt: confirmationTime.toISOString(),
        },
        ipAddress: access.ipAddress ?? null,
      })
    }

    return {
      kind: 'completed' as const,
      payment: completedPayment,
    }
  })

  if (confirmation.kind === 'conflict') {
    if (confirmation.code === 'hold_expired') {
      throw new PaymentFlowError(
        'hold_expired',
        409,
        'The booking hold has expired and cannot be confirmed.',
      )
    }

    if (confirmation.code === 'booking_already_confirmed') {
      throw new PaymentFlowError(
        'booking_already_confirmed',
        409,
        'The booking is already confirmed.',
      )
    }

    if (confirmation.code === 'booking_not_online_payable') {
      throw new PaymentFlowError(
        'booking_not_online_payable',
        409,
        'This booking is not eligible for online payment.',
      )
    }

    if (confirmation.code === 'payment_already_final') {
      throw new PaymentFlowError(
        'payment_already_final',
        409,
        'The payment is already finalized and cannot be completed.',
      )
    }

    throw new PaymentFlowError(
      'booking_not_confirmable',
      409,
      'The booking can no longer be confirmed.',
    )
  }

  return confirmation.payment
}
