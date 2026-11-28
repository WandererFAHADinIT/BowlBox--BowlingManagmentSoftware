import { parseTimeToMinutes, type VenueSettings } from '@bowlbox/shared'

import { formatCurrency, formatTimeLabel } from './format.ts'

interface VenueHeroProps {
  venue: VenueSettings
}

export function VenueHero({ venue }: VenueHeroProps) {
  const opening = formatTimeLabel(parseTimeToMinutes(venue.openingTime))
  const closing = formatTimeLabel(parseTimeToMinutes(venue.closingTime))

  return (
    <section className="venue-hero venue-strip" aria-labelledby="hero-title">
      <div className="venue-strip__main">
        <p className="bb-kicker">Online reservations · {venue.name}</p>
        <h1 id="hero-title" className="venue-strip__heading bb-display">
          Your lane{' '}
          <em>is waiting.</em>
        </h1>
        <p className="hero-lede venue-strip__lede">
          Pick a date, select a start time, and choose an available lane to reserve your session.
        </p>
      </div>

      <aside
        className="venue-facts venue-strip__facts"
        id="venue-info"
        aria-label="Venue information"
      >
        <div className="venue-strip__fact-item">
          <span className="venue-strip__fact-label">Hours</span>
          <strong className="venue-strip__fact-value">
            {opening} – {closing}
          </strong>
        </div>

        <div className="venue-strip__fact-item">
          <span className="venue-strip__fact-label">Lanes</span>
          <strong className="venue-strip__fact-value">
            {venue.lanes.length} lanes (up to {venue.maxBowlersPerLane} bowlers)
          </strong>
        </div>

        <div className="venue-strip__fact-item">
          <span className="venue-strip__fact-label">Session</span>
          <strong className="venue-strip__fact-value">
            {venue.playDurationMinutes} min play
          </strong>
        </div>

        <div className="venue-strip__fact-item venue-strip__fact-item--price">
          <span className="venue-strip__fact-label">Lane Price</span>
          <strong className="venue-strip__fact-value venue-strip__price">
            {formatCurrency(venue.pricing.lanePerSessionMinor, venue.currency)}
            <small> / session</small>
          </strong>
        </div>
      </aside>
    </section>
  )
}
