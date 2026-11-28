import type { BookingDetails, PaymentDetails, VenueSettings } from '@bowlbox/shared'

import { formatIsoLongDate } from './dateUtils.ts'
import { formatCurrency, formatIsoTimeRange } from './format.ts'

interface BookingConfirmationProps {
  venue: VenueSettings
  booking: BookingDetails
  payment: PaymentDetails
  onBookAnother: () => void
}

function formatShoeSelections(booking: BookingDetails): string {
  if (booking.shoeSelections.length === 0) {
    return 'No shoe rental'
  }

  return booking.shoeSelections
    .map((selection) => `${selection.quantity} × Size ${selection.size}`)
    .join(', ')
}

export function BookingConfirmation({
  venue,
  booking,
  payment,
  onBookAnother,
}: BookingConfirmationProps) {
  return (
    <main className="confirmation">
      <section className="confirmation-card" aria-labelledby="confirmation-heading">
        <div className="confirmation-icon-wrapper" aria-hidden="true">
          <span className="confirmation-icon">✓</span>
        </div>
        <p className="eyebrow">Booking confirmed</p>
        <h1 id="confirmation-heading">
          You're all set, {booking.customer.firstName}.
        </h1>
        <p className="confirmation-lede">
          {booking.lane.name} is reserved for you at {venue.name}.
        </p>

        <div className="confirmation-reference">
          <span>Booking ID</span>
          <strong>{booking.bookingId}</strong>
        </div>

        <dl className="confirmation-details">
          <div>
            <dt>Date</dt>
            <dd>{formatIsoLongDate(booking.startTime, booking.timezone)}</dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>{formatIsoTimeRange(booking.startTime, booking.endTime, booking.timezone)}</dd>
          </div>
          <div>
            <dt>Lane</dt>
            <dd>{booking.lane.name}</dd>
          </div>
          <div>
            <dt>Bowlers</dt>
            <dd>
              {booking.partySize} {booking.partySize === 1 ? 'bowler' : 'bowlers'}
            </dd>
          </div>
          <div>
            <dt>Shoe rental</dt>
            <dd>{formatShoeSelections(booking)}</dd>
          </div>
          <div>
            <dt>Booked for</dt>
            <dd>
              {booking.customer.firstName} {booking.customer.lastName}
            </dd>
          </div>
        </dl>

        <div className="confirmation-total">
          <span>Total paid</span>
          <strong>{formatCurrency(booking.priceBreakdown.totalMinor, venue.currency)}</strong>
        </div>

        <p className="confirmation-note">
          Payment succeeded for {formatCurrency(payment.amountMinor, payment.currency)}.
          Email delivery is not enabled in this demo.
        </p>

        <div className="confirmation-actions">
          <button className="button button--primary" type="button" onClick={onBookAnother}>
            Book another lane
          </button>
        </div>
      </section>
    </main>
  )
}
