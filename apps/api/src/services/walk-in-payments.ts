import type { SimulatedPaymentOutcome } from '@bowlbox/shared'

import { prisma } from '../db/prisma.js'
import { toWalkInOnlinePayment } from '../http/booking-response.js'
import {
  readWalkInPaymentToken,
  type WalkInPaymentTokenPayload,
} from '../payments/walk-in-payment-token.js'
import { bookingInclude } from './bookings.js'
import {
  completeWalkInSimulatedPayment,
  initiateWalkInCheckout,
  PaymentFlowError,
  type PaymentRecord,
} from './payments.js'

const walkInPaymentInclude = {
  ...bookingInclude,
  payments: {
    orderBy: {
      createdAt: 'desc',
    },
    take: 10,
  },
} as const

function readTokenOrThrow(
  token: string,
  now: Date,
): WalkInPaymentTokenPayload {
  const payload = readWalkInPaymentToken(token, now)

  if (!payload) {
    throw new PaymentFlowError(
      'payment_access_denied',
      403,
      'This payment link is invalid or has expired.',
    )
  }

  return payload
}

async function findWalkInBooking(bookingId: string) {
  const booking = await prisma.booking.findUnique({
    where: {
      id: bookingId,
    },
    include: walkInPaymentInclude,
  })

  if (!booking || booking.source !== 'walk_in') {
    throw new PaymentFlowError(
      'payment_access_denied',
      403,
      'This payment link is invalid or has expired.',
    )
  }

  return booking
}

export async function getWalkInPaymentByToken(
  token: string,
  now = new Date(),
) {
  const payload = readTokenOrThrow(token, now)
  const booking = await findWalkInBooking(payload.bookingId)

  return toWalkInOnlinePayment(booking)
}

export async function initiateWalkInPaymentByToken(
  token: string,
  now = new Date(),
  ipAddress?: string | null,
): Promise<PaymentRecord> {
  const payload = readTokenOrThrow(token, now)

  return initiateWalkInCheckout(payload.bookingId, now, ipAddress)
}

export async function completeWalkInPaymentByToken(
  token: string,
  paymentId: string,
  outcome: SimulatedPaymentOutcome,
  now = new Date(),
  ipAddress?: string | null,
): Promise<PaymentRecord> {
  const payload = readTokenOrThrow(token, now)

  return completeWalkInSimulatedPayment(
    paymentId,
    payload.bookingId,
    outcome,
    now,
    ipAddress,
  )
}
