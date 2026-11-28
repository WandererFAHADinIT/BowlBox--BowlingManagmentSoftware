import type { VenueSettings } from '@bowlbox/shared'

import {
  formatDayNumber,
  formatLongDate,
  formatMonth,
  formatWeekday,
  getBookingWindowDates,
  isToday,
} from './dateUtils.ts'
import { SectionHeading } from './SectionHeading.tsx'

interface DateSelectorProps {
  venue: VenueSettings
  selectedDate: string
  onSelect: (date: string) => void
}

export function DateSelector({ venue, selectedDate, onSelect }: DateSelectorProps) {
  const dates = getBookingWindowDates(venue)

  return (
    <section className="booking-card" aria-labelledby="date-heading">
      <SectionHeading
        step="1"
        id="date-heading"
        title="Choose a date"
        description={`Bookings are open for the next ${venue.bookingWindowDays} days.`}
      />

      <div className="date-strip-wrapper">
        <div className="date-grid" role="group" aria-label="Available booking dates">
          {dates.map((date) => {
            const selected = date === selectedDate
            const today = isToday(date, venue)

            return (
              <button
                key={date}
                type="button"
                className={`date-card${selected ? ' is-selected' : ''}`}
                aria-pressed={selected}
                aria-label={`${formatLongDate(date)}${today ? ', today' : ''}`}
                onClick={() => onSelect(date)}
              >
                <span className="date-weekday">{formatWeekday(date)}</span>
                <span className="date-day">{formatDayNumber(date)}</span>
                <span className="date-month">{formatMonth(date)}</span>
                {today ? <span className="date-today">Today</span> : null}
              </button>
            )
          })}
        </div>
      </div>
    </section>
  )
}
