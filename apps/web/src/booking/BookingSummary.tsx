import type {
  BookingStartTime,
  Lane,
  ShoeSelection,
  VenueSettings,
} from '@bowlbox/shared'

import { formatLongDate } from './dateUtils.ts'
import { formatCurrency, formatTimeRange } from './format.ts'
import type { BookingPrice } from './types.ts'

interface BookingSummaryProps {
  venue: VenueSettings
  date: string
  start: BookingStartTime | null
  lane: Lane | null
  partySize: number
  shoeRental: boolean
  shoeSelections: ShoeSelection[]
  price: BookingPrice
  isSubmitting?: boolean
  error?: string
}

export function BookingSummary({
  venue,
  date,
  start,
  lane,
  partySize,
  shoeRental,
  shoeSelections,
  price,
  isSubmitting = false,
  error,
}: BookingSummaryProps) {
  return (
    <aside className="booking-summary" aria-labelledby="summary-heading">
      <div className="summary-header">
        <p className="eyebrow">Your session</p>
        <h2 id="summary-heading">Booking summary</h2>
      </div>

      <dl className="summary-details">
        <div className="summary-row">
          <dt>Date</dt>
          <dd>{formatLongDate(date)}</dd>
        </div>
        <div className="summary-row">
          <dt>Time</dt>
          <dd className={start ? 'summary-value' : 'summary-value summary-value--pending'}>
            {start
              ? formatTimeRange(start.minutesFromMidnight, venue.playDurationMinutes)
              : 'Choose a time'}
          </dd>
        </div>
        <div className="summary-row">
          <dt>Lane</dt>
          <dd className={lane ? 'summary-value' : 'summary-value summary-value--pending'}>
            {lane ? lane.name : 'Choose a lane'}
          </dd>
        </div>
        <div className="summary-row">
          <dt>Bowlers</dt>
          <dd>
            {partySize} {partySize === 1 ? 'bowler' : 'bowlers'}
          </dd>
        </div>
        <div className="summary-row">
          <dt>Shoe rental</dt>
          <dd>{shoeRental ? `${partySize} pair${partySize > 1 ? 's' : ''}` : 'Not included'}</dd>
        </div>
      </dl>

      {shoeRental ? (
        <div className="summary-shoes-section">
          <ul className="summary-shoes" aria-label="Selected shoe sizes">
            {shoeSelections.length > 0 ? (
              shoeSelections.map((selection) => (
                <li key={selection.size}>
                  {selection.quantity} × Size {selection.size}
                </li>
              ))
            ) : (
              <li className="summary-shoes--empty">Choose a shoe size for each bowler.</li>
            )}
          </ul>
        </div>
      ) : null}

      <div className="summary-prices">
        <div className="summary-price-row">
          <span>Lane session</span>
          <strong>{formatCurrency(price.laneMinor, venue.currency)}</strong>
        </div>
        <div className="summary-price-row">
          <span>Shoe rental</span>
          <strong>{formatCurrency(price.shoesMinor, venue.currency)}</strong>
        </div>
        <div className="summary-total">
          <span>Estimated total</span>
          <strong>{formatCurrency(price.totalMinor, venue.currency)}</strong>
        </div>
      </div>

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="summary-action-bar">
        <div className="summary-action-bar__preview" aria-hidden="true">
          <span className="summary-action-bar__label">Estimated total</span>
          <strong className="summary-action-bar__total">
            {formatCurrency(price.totalMinor, venue.currency)}
          </strong>
        </div>

        <button
          className="button button--primary button--wide summary-action-button"
          type="submit"
          disabled={isSubmitting}
        >
          {isSubmitting ? 'Holding your lane…' : 'Hold lane & continue'}
        </button>
      </div>

      <p className="summary-note">
        We will hold this lane for {venue.holdDurationMinutes} minutes while you
        complete the simulated payment. The final price is confirmed by the venue
        server.
      </p>
    </aside>
  )
}
