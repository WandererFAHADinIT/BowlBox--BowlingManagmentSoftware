import {
  generateBookingStartTimes,
  getZonedParts,
  parseCalendarDate,
  type VenueSettings,
} from '@bowlbox/shared'

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toCalendarDate(year: number, month: number, day: number): string {
  return `${year}-${pad(month)}-${pad(day)}`
}

function toDisplayDate(calendarDate: string): Date {
  const [year, month, day] = parseCalendarDate(calendarDate)

  return new Date(Date.UTC(year, month - 1, day, 12))
}

const weekdayFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  timeZone: 'UTC',
})

const dayFormatter = new Intl.DateTimeFormat('en-US', {
  day: 'numeric',
  timeZone: 'UTC',
})

const monthFormatter = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  timeZone: 'UTC',
})

const longDateFormatter = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'UTC',
})

export function getVenueToday(venue: VenueSettings): string {
  const parts = getZonedParts(new Date(), venue.timezone)

  return toCalendarDate(parts.year, parts.month, parts.day)
}

export function addCalendarDays(calendarDate: string, days: number): string {
  const [year, month, day] = parseCalendarDate(calendarDate)
  const date = new Date(Date.UTC(year, month - 1, day + days))

  return toCalendarDate(date.getUTCFullYear(), date.getUTCMonth() + 1, date.getUTCDate())
}

export function getBookingWindowDates(venue: VenueSettings): string[] {
  const today = getVenueToday(venue)

  return Array.from({ length: venue.bookingWindowDays }, (_, index) =>
    addCalendarDays(today, index),
  )
}

export function getInitialBookingDate(venue: VenueSettings): string {
  const dates = getBookingWindowDates(venue)
  const now = Date.now()

  for (const date of dates) {
    const hasUpcomingStart = generateBookingStartTimes(date, venue).some(
      (start) => new Date(start.startTime).getTime() > now,
    )

    if (hasUpcomingStart) {
      return date
    }
  }

  return dates[0] ?? getVenueToday(venue)
}

export function isToday(calendarDate: string, venue: VenueSettings): boolean {
  return calendarDate === getVenueToday(venue)
}

export function formatWeekday(calendarDate: string): string {
  return weekdayFormatter.format(toDisplayDate(calendarDate))
}

export function formatDayNumber(calendarDate: string): string {
  return dayFormatter.format(toDisplayDate(calendarDate))
}

export function formatMonth(calendarDate: string): string {
  return monthFormatter.format(toDisplayDate(calendarDate))
}

export function formatLongDate(calendarDate: string): string {
  return longDateFormatter.format(toDisplayDate(calendarDate))
}

export function formatIsoLongDate(isoDateTime: string, timezone: string): string {
  const parts = getZonedParts(new Date(isoDateTime), timezone)

  return formatLongDate(toCalendarDate(parts.year, parts.month, parts.day))
}
