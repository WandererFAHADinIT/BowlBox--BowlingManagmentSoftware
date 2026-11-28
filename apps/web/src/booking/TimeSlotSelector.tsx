import type { BookingStartTime, VenueSettings } from '@bowlbox/shared'

import { formatTimeLabel } from './format.ts'
import { SectionHeading } from './SectionHeading.tsx'

export interface TimeSlotOption {
  slot: BookingStartTime
  available: boolean
}

interface TimeSlotSelectorProps {
  venue: VenueSettings
  options: TimeSlotOption[]
  selectedMinutes: number | null
  onSelect: (slot: BookingStartTime) => void
  loading?: boolean
  loadError?: string
  emptyMessage?: string
  onRetry?: () => void
  error?: string
}

interface TimeGroup {
  label: string
  sublabel: string
  options: TimeSlotOption[]
}

function groupOptions(options: TimeSlotOption[]): TimeGroup[] {
  const morning = options.filter((option) => option.slot.minutesFromMidnight < 12 * 60)
  const afternoon = options.filter(
    (option) =>
      option.slot.minutesFromMidnight >= 12 * 60 &&
      option.slot.minutesFromMidnight < 17 * 60,
  )
  const evening = options.filter((option) => option.slot.minutesFromMidnight >= 17 * 60)

  return [
    { label: 'Morning', sublabel: 'Before 12:00 PM', options: morning },
    { label: 'Afternoon', sublabel: '12:00 PM – 5:00 PM', options: afternoon },
    { label: 'Evening', sublabel: '5:00 PM and later', options: evening },
  ].filter((group) => group.options.length > 0)
}

export function TimeSlotSelector({
  venue,
  options,
  selectedMinutes,
  onSelect,
  loading = false,
  loadError,
  emptyMessage = 'No sessions are available for this date. Try another date.',
  onRetry,
  error,
}: TimeSlotSelectorProps) {
  const groups = groupOptions(options)

  return (
    <section className="booking-card" aria-labelledby="time-heading">
      <SectionHeading
        step="2"
        id="time-heading"
        title="Pick a start time"
        description={`Sessions run for ${venue.playDurationMinutes} minutes. Grey slots are already booked.`}
      />

      {error ? (
        <p className="field-error" role="alert">
          {error}
        </p>
      ) : null}

      {loadError ? (
        <div className="availability-notice" role="alert">
          <p className="field-error">{loadError}</p>
          {onRetry ? (
            <button className="button button--secondary" type="button" onClick={onRetry}>
              Try again
            </button>
          ) : null}
        </div>
      ) : loading ? (
        <div className="availability-loading" aria-busy="true">
          <p className="availability-message" role="status">
            Checking live availability…
          </p>
          <div className="time-slots-skeleton" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <div key={index} className="time-slot-skeleton" />
            ))}
          </div>
        </div>
      ) : groups.length === 0 ? (
        <p className="availability-message">{emptyMessage}</p>
      ) : (
        <div className="time-groups">
          {groups.map((group) => (
            <div className="time-group" key={group.label}>
              <div className="time-group__header">
                <h3 className="time-group__label">{group.label}</h3>
                <span className="time-group__sublabel">{group.sublabel}</span>
              </div>
              <div className="time-slots">
                {group.options.map(({ slot, available }) => {
                  const selected = selectedMinutes === slot.minutesFromMidnight
                  const status = selected ? 'Selected' : available ? 'Open' : 'Full'

                  return (
                    <button
                      key={slot.startTime}
                      type="button"
                      className={`time-slot${selected ? ' is-selected' : ''}${
                        available ? '' : ' is-unavailable'
                      }`}
                      disabled={!available}
                      aria-pressed={selected}
                      aria-label={`${formatTimeLabel(slot.minutesFromMidnight)} to ${formatTimeLabel(
                        slot.minutesFromMidnight + venue.playDurationMinutes,
                      )}${available ? '' : ' — unavailable'}`}
                      onClick={() => onSelect(slot)}
                    >
                      <span className="time-slot__time">
                        {formatTimeLabel(slot.minutesFromMidnight)}
                      </span>
                      <span className="time-slot__status">{status}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <p className="section-note">
        Each session includes {venue.playDurationMinutes} minutes of play and a{' '}
        {venue.cleanupDurationMinutes}-minute lane reset.
      </p>
    </section>
  )
}
