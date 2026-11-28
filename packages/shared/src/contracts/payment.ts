import { z } from 'zod'

import { currencyCodeSchema, isoDateTimeSchema } from './common.ts'

export const paymentStatuses = [
  'pending',
  'succeeded',
  'failed',
  'cancelled',
  'refunded',
] as const

export type PaymentStatus = (typeof paymentStatuses)[number]

export const paymentStatusSchema = z.enum(paymentStatuses)

export const paymentResultSchema = z.object({
  paymentId: z.string().min(1),
  status: paymentStatusSchema,
  amountMinor: z.number().int().nonnegative(),
  currency: currencyCodeSchema,
  providerReference: z.string().min(1).optional(),
  failureReason: z.string().min(1).optional(),
  processedAt: isoDateTimeSchema,
})

export type PaymentResult = z.infer<typeof paymentResultSchema>

export const paymentDetailsSchema = z.object({
  paymentId: z.string().min(1),
  bookingId: z.string().min(1),
  status: paymentStatusSchema,
  amountMinor: z.number().int().nonnegative(),
  currency: currencyCodeSchema,
  provider: z.string().min(1),
  failureReason: z.string().min(1).nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
  paidAt: isoDateTimeSchema.nullable(),
})

export type PaymentDetails = z.infer<typeof paymentDetailsSchema>

export const paymentNextActionSchema = z.object({
  type: z.literal('simulate_payment'),
  paymentId: z.string().min(1),
})

export type PaymentNextAction = z.infer<typeof paymentNextActionSchema>

export const simulatedPaymentOutcomeSchema = z.enum([
  'succeed',
  'fail',
  'cancel',
])

export type SimulatedPaymentOutcome = z.infer<
  typeof simulatedPaymentOutcomeSchema
>

export const simulatePaymentRequestSchema = z.object({
  outcome: simulatedPaymentOutcomeSchema,
})

export type SimulatePaymentRequest = z.infer<
  typeof simulatePaymentRequestSchema
>
