import type { Lane, VenueSettings } from '@bowlbox/shared'

import { formatCurrency } from './format.ts'
import { SectionHeading } from './SectionHeading.tsx'

export interface LaneOption {
  lane: Lane
  available: boolean
}

interface LaneSelectorProps {
  venue: VenueSettings
  options: LaneOption[]
  selectedLaneId: string | null
  timeSelected: boolean
  onSelect: (laneId: string) => void
  error?: string
}

export function LaneSelector({
  venue,
  options,
  selectedLaneId,
  timeSelected,
  onSelect,
  error,
}: LaneSelectorProps) {
  return (
    <section className="booking-card" aria-labelledby="lane-heading">
      <SectionHeading
        step="3"
        id="lane-heading"
        title="Choose your lane"
        description={
          timeSelected
            ? 'Pick any lane that is still available for your selected time.'
            : 'Choose a start time first to see live lane availability.'
        }
      />

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      <div className="lane-grid">
        {options.map(({ lane, available }) => {
          const selected = lane.id === selectedLaneId
          const status = !timeSelected ? 'Pick a time' : available ? 'Available' : 'Booked'

          return (
            <button
              key={lane.id}
              type="button"
              className={`lane-card${selected ? ' is-selected' : ''}`}
              disabled={!timeSelected || !available}
              aria-pressed={selected}
              aria-label={`${lane.name}, ${status}`}
              onClick={() => onSelect(lane.id)}
            >
              <div className="lane-card__top">
                <span className="lane-card__number" aria-hidden="true">
                  {String(lane.number).padStart(2, '0')}
                </span>
                <span
                  className={`lane-status${
                    !timeSelected
                      ? ' is-pending'
                      : available
                        ? ' is-available'
                        : ' is-unavailable'
                  }`}
                >
                  {status}
                </span>
              </div>
              <div className="lane-card__body">
                <strong className="lane-card__title">{lane.name}</strong>
                <span className="lane-card__meta">
                  Up to {venue.maxBowlersPerLane} bowlers
                </span>
              </div>
              <div className="lane-card__footer">
                <span className="lane-card__price">
                  {formatCurrency(venue.pricing.lanePerSessionMinor, venue.currency)}
                  <small> / session</small>
                </span>
              </div>
            </button>
          )
        })}
      </div>
    </section>
  )
}
