import { z } from 'zod'

import { calendarDateSchema, isoDateTimeSchema } from './common.ts'
import { guestCustomerSchema, shoeSelectionSchema } from './customer.ts'
import {
  paymentDetailsSchema,
  paymentNextActionSchema,
  paymentResultSchema,
} from './payment.ts'
import { priceBreakdownSchema } from './pricing.ts'
import { laneSchema } from './venue.ts'

export const availabilityQuerySchema = z.object({
  date: calendarDateSchema,
  partySize: z.number().int().min(1).optional(),
  laneIds: z.array(z.string().min(1)).min(1).optional(),
})

export type AvailabilityQuery = z.infer<typeof availabilityQuerySchema>

export const availabilitySlotSchema = z.object({
  laneId: z.string().min(1),
  startTime: isoDateTimeSchema,
  endTime: isoDateTimeSchema,
  cleanupEndTime: isoDateTimeSchema,
  available: z.boolean(),
  priceMinor: z.number().int().nonnegative(),
})

export type AvailabilitySlot = z.infer<typeof availabilitySlotSchema>

export const availabilityResponseSchema = z.object({
  venueId: z.string().min(1),
  date: calendarDateSchema,
  timezone: z.string().min(1),
  slots: z.array(availabilitySlotSchema),
})

export type AvailabilityResponse = z.infer<typeof availabilityResponseSchema>

export const bookingHoldRequestSchema = z.object({
  venueId: z.string().min(1),
  laneId: z.string().min(1),
  date: calendarDateSchema,
  startTime: isoDateTimeSchema,
  partySize: z.number().int().min(1),
  customer: guestCustomerSchema,
  shoeSelections: z.array(shoeSelectionSchema),
})

export type BookingHoldRequest = z.infer<typeof bookingHoldRequestSchema>

export const bookingHoldResponseSchema = z.object({
  holdId: z.string().min(1),
  status: z.literal('held'),
  expiresAt: isoDateTimeSchema,
  venueId: z.string().min(1),
  laneId: z.string().min(1),
  startTime: isoDateTimeSchema,
  endTime: isoDateTimeSchema,
  cleanupEndTime: isoDateTimeSchema,
  priceBreakdown: priceBreakdownSchema,
})

export type BookingHoldResponse = z.infer<typeof bookingHoldResponseSchema>

export const bookingStatuses = [
  'held',
  'pending_payment',
  'confirmed',
  'checked_in',
  'in_progress',
  'completed',
  'cancelled',
  'expired',
  'no_show',
] as const

export type BookingStatus = (typeof bookingStatuses)[number]

export const bookingStatusSchema = z.enum(bookingStatuses)

export const bookingSources = ['online', 'walk_in'] as const

export type BookingSource = (typeof bookingSources)[number]

export const bookingSourceSchema = z.enum(bookingSources)

export const bookingStartModes = ['scheduled', 'immediate'] as const

export type BookingStartMode = (typeof bookingStartModes)[number]

export const bookingStartModeSchema = z.enum(bookingStartModes)

export const bookingCustomerSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.email().nullable(),
  phone: z.string().trim().min(5).max(30).nullable(),
})

export type BookingCustomer = z.infer<typeof bookingCustomerSchema>

/**
 * Statuses that occupy a lane. Terminal or expired bookings do not block a
 * lane, and an expired `held` booking is handled separately by expiry logic.
 */
export const laneBlockingBookingStatuses = [
  'held',
  'pending_payment',
  'confirmed',
  'checked_in',
  'in_progress',
] as const satisfies readonly BookingStatus[]

export type LaneBlockingBookingStatus = (typeof laneBlockingBookingStatuses)[number]

export const walkInPaymentEligibleBookingStatuses = [
  'confirmed',
  'checked_in',
  'in_progress',
  'completed',
] as const satisfies readonly BookingStatus[]

export type WalkInPaymentEligibleBookingStatus =
  (typeof walkInPaymentEligibleBookingStatuses)[number]

export const cashSettlementEligibleBookingStatuses =
  walkInPaymentEligibleBookingStatuses

export type CashSettlementEligibleBookingStatus =
  WalkInPaymentEligibleBookingStatus

export const staffWalkInPaymentStateSchema = z.enum([
  'unpaid',
  'pending',
  'paid',
])

export type StaffWalkInPaymentState = z.infer<
  typeof staffWalkInPaymentStateSchema
>

export const bookingSummarySchema = z.object({
  bookingId: z.string().min(1),
  status: bookingStatusSchema,
  venueId: z.string().min(1),
  venueName: z.string().min(1),
  timezone: z.string().min(1),
  lane: laneSchema,
  customer: guestCustomerSchema,
  startTime: isoDateTimeSchema,
  endTime: isoDateTimeSchema,
  partySize: z.number().int().min(1),
  shoeSelections: z.array(shoeSelectionSchema),
  priceBreakdown: priceBreakdownSchema,
  payment: paymentResultSchema.optional(),
  createdAt: isoDateTimeSchema,
})

export type BookingSummary = z.infer<typeof bookingSummarySchema>

export const bookingDetailsSchema = z.object({
  bookingId: z.string().min(1),
  status: bookingStatusSchema,
  venueId: z.string().min(1),
  venueName: z.string().min(1),
  timezone: z.string().min(1),
  lane: laneSchema,
  customer: bookingCustomerSchema,
  startTime: isoDateTimeSchema,
  endTime: isoDateTimeSchema,
  cleanupEndTime: isoDateTimeSchema,
  actualStartAt: isoDateTimeSchema.nullable().optional(),
  actualEndAt: isoDateTimeSchema.nullable().optional(),
  partySize: z.number().int().min(1),
  shoeSelections: z.array(shoeSelectionSchema),
  priceBreakdown: priceBreakdownSchema,
  holdExpiresAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
})

export type BookingDetails = z.infer<typeof bookingDetailsSchema>

const walkInCustomerSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.string().trim().pipe(z.email()).optional(),
  phone: z.string().trim().min(5).max(30).optional(),
})

const walkInBookingBaseSchema = z.object({
  laneId: z.string().min(1),
  customer: walkInCustomerSchema,
  partySize: z.number().int().min(1),
  shoeSelections: z.array(shoeSelectionSchema),
  staffNote: z.string().trim().max(500).optional(),
})

export const createWalkInBookingRequestSchema = z.discriminatedUnion('mode', [
  walkInBookingBaseSchema.extend({
    mode: z.literal('scheduled'),
    date: calendarDateSchema,
    startTime: isoDateTimeSchema,
  }),
  walkInBookingBaseSchema.extend({
    mode: z.literal('immediate'),
  }),
])

export type CreateWalkInBookingRequest = z.infer<
  typeof createWalkInBookingRequestSchema
>

export const staffWalkInBookingSchema = bookingDetailsSchema.extend({
  source: bookingSourceSchema,
  startMode: bookingStartModeSchema,
  createdByStaffId: z.uuid().nullable(),
  staffNote: z.string().nullable(),
  paymentState: staffWalkInPaymentStateSchema,
  payment: paymentDetailsSchema.nullable(),
  onlinePaymentToken: z.string().min(1),
})

export type StaffWalkInBooking = z.infer<typeof staffWalkInBookingSchema>

export const walkInOnlinePaymentCustomerSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
})

export const walkInOnlinePaymentSchema = bookingDetailsSchema
  .omit({
    customer: true,
    bookingId: true,
  })
  .extend({
    customer: walkInOnlinePaymentCustomerSchema,
    paymentState: staffWalkInPaymentStateSchema,
    payment: paymentDetailsSchema.nullable(),
  })

export type WalkInOnlinePayment = z.infer<
  typeof walkInOnlinePaymentSchema
>

export const staffWalkInBookingListResponseSchema = z.object({
  bookings: z.array(staffWalkInBookingSchema),
})

export type StaffWalkInBookingListResponse = z.infer<
  typeof staffWalkInBookingListResponseSchema
>

export const checkoutResponseSchema = z.object({
  bookingId: z.string().min(1).optional(),
  bookingStatus: bookingStatusSchema,
  payment: paymentDetailsSchema,
  nextAction: paymentNextActionSchema.nullable(),
})

export type CheckoutResponse = z.infer<typeof checkoutResponseSchema>

export const paymentCompletionResponseSchema = z.object({
  bookingId: z.string().min(1).optional(),
  bookingStatus: bookingStatusSchema,
  payment: paymentDetailsSchema,
})

export type PaymentCompletionResponse = z.infer<
  typeof paymentCompletionResponseSchema
>

export const cashPaymentResponseSchema = z.object({
  bookingId: z.string().min(1),
  bookingStatus: bookingStatusSchema,
  payment: paymentDetailsSchema,
})

export type CashPaymentResponse = z.infer<
  typeof cashPaymentResponseSchema
>

export const cancelPendingPaymentResponseSchema = z.object({
  bookingId: z.string().min(1),
  bookingStatus: bookingStatusSchema,
  payment: paymentDetailsSchema,
})

export type CancelPendingPaymentResponse = z.infer<
  typeof cancelPendingPaymentResponseSchema
>

export const bookingShoeStates = [
  'none',
  'reserved',
  'checked_out',
  'returned',
] as const

export type BookingShoeState = (typeof bookingShoeStates)[number]

export const bookingShoeStateSchema = z.enum(bookingShoeStates)

export const bookingLifecycleActionsSchema = z.object({
  canCheckIn: z.boolean(),
  canStart: z.boolean(),
  canComplete: z.boolean(),
  canCancel: z.boolean(),
  canMarkNoShow: z.boolean(),
  canIssueShoes: z.boolean(),
  canReturnShoes: z.boolean(),
  reasons: z.record(z.string(), z.string()).optional(),
})

export type BookingLifecycleActions = z.infer<
  typeof bookingLifecycleActionsSchema
>

export const staffBookingSchema = bookingDetailsSchema.extend({
  source: bookingSourceSchema,
  startMode: bookingStartModeSchema,
  createdByStaffId: z.uuid().nullable(),
  staffNote: z.string().nullable(),
  paymentState: staffWalkInPaymentStateSchema,
  payment: paymentDetailsSchema.nullable(),
  shoeState: bookingShoeStateSchema,
  actions: bookingLifecycleActionsSchema,
})

export type StaffBooking = z.infer<typeof staffBookingSchema>

export const staffBookingListResponseSchema = z.object({
  bookings: z.array(staffBookingSchema),
})

export type StaffBookingListResponse = z.infer<
  typeof staffBookingListResponseSchema
>

export const cancelBookingRequestSchema = z.object({
  reason: z.string().trim().max(500).optional(),
})

export type CancelBookingRequest = z.infer<typeof cancelBookingRequestSchema>

