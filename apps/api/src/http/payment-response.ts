import type { Payment } from '@prisma/client'
import {
  cancelPendingPaymentResponseSchema,
  cashPaymentResponseSchema,
  checkoutResponseSchema,
  formatZonedIsoString,
  paymentCompletionResponseSchema,
  paymentDetailsSchema,
  type CancelPendingPaymentResponse,
  type CashPaymentResponse,
  type CheckoutResponse,
  type PaymentCompletionResponse,
  type PaymentDetails,
} from '@bowlbox/shared'

import type { PaymentRecord } from '../services/payments.js'

export function toPaymentDetailsWithTimezone(
  payment: Payment,
  timezone: string,
): PaymentDetails {
  return paymentDetailsSchema.parse({
    paymentId: payment.id,
    bookingId: payment.bookingId,
    status: payment.status,
    amountMinor: payment.amountMinor,
    currency: payment.currency,
    provider: payment.provider,
    failureReason: payment.failureReason,
    createdAt: formatZonedIsoString(payment.createdAt, timezone),
    updatedAt: formatZonedIsoString(payment.updatedAt, timezone),
    paidAt: payment.paidAt
      ? formatZonedIsoString(payment.paidAt, timezone)
      : null,
  })
}

export function toPaymentDetails(payment: PaymentRecord): PaymentDetails {
  return toPaymentDetailsWithTimezone(
    payment,
    payment.booking.venue.timezone,
  )
}

export function toCheckoutResponse(
  payment: PaymentRecord,
): CheckoutResponse {
  const isWalkIn = payment.booking.source === 'walk_in'
  return checkoutResponseSchema.parse({
    ...(isWalkIn ? {} : { bookingId: payment.bookingId }),
    bookingStatus: payment.booking.status,
    payment: toPaymentDetails(payment),
    nextAction:
      payment.status === 'pending'
        ? {
            type: 'simulate_payment',
            paymentId: payment.id,
          }
        : null,
  })
}

export function toPaymentCompletionResponse(
  payment: PaymentRecord,
): PaymentCompletionResponse {
  const isWalkIn = payment.booking.source === 'walk_in'
  return paymentCompletionResponseSchema.parse({
    ...(isWalkIn ? {} : { bookingId: payment.bookingId }),
    bookingStatus: payment.booking.status,
    payment: toPaymentDetails(payment),
  })
}

export function toCashPaymentResponse(
  payment: PaymentRecord,
): CashPaymentResponse {
  return cashPaymentResponseSchema.parse({
    bookingId: payment.bookingId,
    bookingStatus: payment.booking.status,
    payment: toPaymentDetails(payment),
  })
}

export function toCancelPendingPaymentResponse(
  payment: PaymentRecord,
): CancelPendingPaymentResponse {
  return cancelPendingPaymentResponseSchema.parse({
    bookingId: payment.bookingId,
    bookingStatus: payment.booking.status,
    payment: toPaymentDetails(payment),
  })
}
