import type { Payment, ShoeReservation } from '@prisma/client'
import {
  bookingDetailsSchema,
  formatZonedIsoString,
  staffBookingSchema,
  staffWalkInBookingSchema,
  walkInOnlinePaymentSchema,
  type BookingDetails,
  type BookingLifecycleActions,
  type BookingShoeState,
  type ShoeSelection,
  type StaffBooking,
  type StaffPermission,
  type StaffWalkInBooking,
  type WalkInOnlinePayment,
} from '@bowlbox/shared'

import {
  createWalkInPaymentToken,
  walkInPaymentTokenExpiry,
} from '../payments/walk-in-payment-token.js'
import type { BookingRecord } from '../services/bookings.js'
import { priceBreakdownFromSnapshot } from '../services/pricing.js'
import { toPaymentDetailsWithTimezone } from './payment-response.js'

export type StaffWalkInBookingRecord = BookingRecord & {
  payments?: Payment[]
}

function shoeSelectionsFromBooking(booking: BookingRecord): ShoeSelection[] {
  return booking.shoeReservations.map((reservation) => ({
    size: reservation.shoeSize,
    quantity: reservation.quantity,
  }))
}

export function priceFromBooking(booking: BookingRecord) {
  return priceBreakdownFromSnapshot({
    currency: booking.snapshotCurrency,
    lanePriceMinor: booking.snapshotLanePriceMinor,
    laneSubtotalMinor: booking.snapshotLaneSubtotalMinor,
    shoeRentalUnitPriceMinor: booking.snapshotShoeRentalUnitPriceMinor,
    shoeRentalQuantity: booking.snapshotShoeRentalQuantity,
    shoeRentalSubtotalMinor: booking.snapshotShoeRentalSubtotalMinor,
    totalMinor: booking.snapshotTotalMinor,
  })
}

export function toBookingDetails(booking: BookingRecord): BookingDetails {
  const timezone = booking.venue.timezone

  return bookingDetailsSchema.parse({
    bookingId: booking.id,
    status: booking.status,
    venueId: booking.venueId,
    venueName: booking.venue.name,
    timezone,
    lane: {
      id: booking.lane.id,
      number: booking.lane.number,
      name: booking.lane.name,
      status: booking.lane.status,
    },
    customer: {
      firstName: booking.firstName,
      lastName: booking.lastName,
      email: booking.email,
      phone: booking.phone,
    },
    startTime: formatZonedIsoString(booking.startAt, timezone),
    endTime: formatZonedIsoString(booking.playEndAt, timezone),
    cleanupEndTime: formatZonedIsoString(booking.blockEndAt, timezone),
    actualStartAt: booking.actualStartAt
      ? formatZonedIsoString(booking.actualStartAt, timezone)
      : null,
    actualEndAt: booking.actualEndAt
      ? formatZonedIsoString(booking.actualEndAt, timezone)
      : null,
    partySize: booking.partySize,
    shoeSelections: shoeSelectionsFromBooking(booking),
    priceBreakdown: priceFromBooking(booking),
    holdExpiresAt: booking.holdExpiresAt
      ? formatZonedIsoString(booking.holdExpiresAt, timezone)
      : null,
    createdAt: formatZonedIsoString(booking.createdAt, timezone),
  })
}

export function toStaffWalkInBooking(
  booking: StaffWalkInBookingRecord,
): StaffWalkInBooking {
  const succeededPayment = booking.payments?.find(
    (payment) => payment.status === 'succeeded',
  )
  const pendingPayment = booking.payments?.find(
    (payment) => payment.status === 'pending',
  )
  const payment = succeededPayment ?? pendingPayment ?? null
  const paymentState = succeededPayment
    ? 'paid'
    : pendingPayment
      ? 'pending'
      : 'unpaid'

  return staffWalkInBookingSchema.parse({
    ...toBookingDetails(booking),
    source: booking.source,
    startMode: booking.startMode,
    createdByStaffId: booking.createdByStaffId,
    staffNote: booking.staffNote,
    paymentState,
    payment: payment
      ? toPaymentDetailsWithTimezone(payment, booking.venue.timezone)
      : null,
    onlinePaymentToken: createWalkInPaymentToken(
      booking.id,
      walkInPaymentTokenExpiry(booking.blockEndAt),
    ),
  })
}

export function toWalkInOnlinePayment(
  booking: StaffWalkInBookingRecord,
): WalkInOnlinePayment {
  const succeededPayment = booking.payments?.find(
    (payment) => payment.status === 'succeeded',
  )
  const pendingPayment = booking.payments?.find(
    (payment) => payment.status === 'pending',
  )
  const payment =
    succeededPayment ?? pendingPayment ?? booking.payments?.[0] ?? null
  const paymentState = succeededPayment
    ? 'paid'
    : pendingPayment
      ? 'pending'
      : 'unpaid'
  const details = toBookingDetails(booking)
  const { bookingId: _omittedBookingId, ...customerSafeDetails } = details

  return walkInOnlinePaymentSchema.parse({
    ...customerSafeDetails,
    customer: {
      firstName: details.customer.firstName,
      lastName: details.customer.lastName,
    },
    paymentState,
    payment: payment
      ? toPaymentDetailsWithTimezone(payment, booking.venue.timezone)
      : null,
  })
}

export type StaffBookingRecord = BookingRecord & {
  payments?: Payment[]
  shoeReservations?: ShoeReservation[]
  laneIsBlocked?: boolean
}

export function computeShoeState(
  reservations: ShoeReservation[] | undefined,
): BookingShoeState {
  if (!reservations || reservations.length === 0) {
    return 'none'
  }
  if (reservations.some((r) => r.status === 'checked_out')) {
    return 'checked_out'
  }
  if (reservations.some((r) => r.status === 'reserved')) {
    return 'reserved'
  }
  if (reservations.every((r) => r.status === 'returned')) {
    return 'returned'
  }
  return 'none'
}

export function computeLifecycleActions(
  booking: BookingRecord & { laneIsBlocked?: boolean; payments?: Payment[] },
  now = new Date(),
  permissions?: readonly StaffPermission[],
): BookingLifecycleActions {
  const startTimeMs = booking.startAt.getTime()
  const nowMs = now.getTime()
  const thirtyMinBefore = startTimeMs - 30 * 60_000
  const tenMinAfter = startTimeMs + 10 * 60_000

  const hasReservedShoes =
    booking.shoeReservations?.some((r) => r.status === 'reserved') ?? false
  const hasCheckedOutShoes =
    booking.shoeReservations?.some((r) => r.status === 'checked_out') ?? false

  const isConfirmed = booking.status === 'confirmed'
  const isCheckedIn = booking.status === 'checked_in'
  const isInProgress = booking.status === 'in_progress'

  const canManage = permissions ? permissions.includes('bookings.manage') : true

  const canCheckIn =
    isConfirmed && nowMs >= thirtyMinBefore && nowMs <= tenMinAfter
  const canStart =
    isCheckedIn &&
    booking.lane.status === 'active' &&
    !booking.laneIsBlocked
  const canComplete = isInProgress
  const canCancel = (isConfirmed || isCheckedIn) && canManage
  const canMarkNoShow = isConfirmed && nowMs > tenMinAfter && canManage
  const canIssueShoes =
    (isConfirmed || isCheckedIn || isInProgress) && hasReservedShoes
  const canReturnShoes = hasCheckedOutShoes

  const reasons: Record<string, string> = {}
  if (isConfirmed && nowMs < thirtyMinBefore) {
    reasons.checkIn = 'Check-in opens 30 minutes before scheduled start.'
  } else if (isConfirmed && nowMs > tenMinAfter) {
    reasons.checkIn = 'Check-in window and 10-minute grace period have passed.'
  }

  if (isCheckedIn && booking.lane.status !== 'active') {
    reasons.start = `Lane is currently ${booking.lane.status}.`
  } else if (isCheckedIn && booking.laneIsBlocked) {
    reasons.start = 'Lane currently has an active block.'
  }

  if (isConfirmed && nowMs <= tenMinAfter) {
    reasons.noShow =
      'Grace period active until 10 minutes after scheduled start.'
  } else if (isConfirmed && !canManage) {
    reasons.noShow = 'Marking no-shows requires booking management permission.'
  }

  if ((isConfirmed || isCheckedIn) && !canManage) {
    reasons.cancel = 'Cancelling bookings requires booking management permission.'
  }

  return {
    canCheckIn,
    canStart,
    canComplete,
    canCancel,
    canMarkNoShow,
    canIssueShoes,
    canReturnShoes,
    reasons: Object.keys(reasons).length > 0 ? reasons : undefined,
  }
}

export function toStaffBooking(
  booking: StaffBookingRecord,
  now = new Date(),
  permissions?: readonly StaffPermission[],
): StaffBooking {
  const succeededPayment = booking.payments?.find(
    (payment) => payment.status === 'succeeded',
  )
  const pendingPayment = booking.payments?.find(
    (payment) => payment.status === 'pending',
  )
  const payment = succeededPayment ?? pendingPayment ?? null
  const paymentState = succeededPayment
    ? 'paid'
    : pendingPayment
      ? 'pending'
      : 'unpaid'

  const shoeState = computeShoeState(booking.shoeReservations)
  const actions = computeLifecycleActions(booking, now, permissions)

  return staffBookingSchema.parse({
    ...toBookingDetails(booking),
    source: booking.source,
    startMode: booking.startMode,
    createdByStaffId: booking.createdByStaffId,
    staffNote: booking.staffNote,
    paymentState,
    payment: payment
      ? toPaymentDetailsWithTimezone(payment, booking.venue.timezone)
      : null,
    shoeState,
    actions,
  })
}
