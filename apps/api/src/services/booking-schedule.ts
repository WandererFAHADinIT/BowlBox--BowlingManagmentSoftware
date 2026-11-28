import {
  formatZonedIsoString,
  generateBookingStartTimes,
  getZonedParts,
  parseCalendarDate,
  parseTimeToMinutes,
  zonedDateTimeToUtc,
  type BookingStartTime,
  type VenueSettings,
} from '@bowlbox/shared'

export function addCalendarDays(value: string, days: number): string {
  const [year, month, day] = parseCalendarDate(value)
  const next = new Date(Date.UTC(year, month - 1, day + days))

  return [
    next.getUTCFullYear(),
    String(next.getUTCMonth() + 1).padStart(2, '0'),
    String(next.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

export function getVenueToday(venue: VenueSettings, now = new Date()): string {
  return formatZonedIsoString(now, venue.timezone).slice(0, 10)
}

export function getLastBookableDate(venue: VenueSettings, now = new Date()): string {
  return addCalendarDays(getVenueToday(venue, now), venue.bookingWindowDays - 1)
}

export function isCalendarDateValid(value: string): boolean {
  try {
    parseCalendarDate(value)
    return true
  } catch {
    return false
  }
}

export function isDateInBookingWindow(
  date: string,
  venue: VenueSettings,
  now = new Date(),
): boolean {
  const today = getVenueToday(venue, now)

  return date >= today && date <= getLastBookableDate(venue, now)
}

export function findBookingStartTime(
  date: string,
  requestedStartTime: string,
  venue: VenueSettings,
): BookingStartTime | null {
  const requestedMs = new Date(requestedStartTime).getTime()

  if (!Number.isFinite(requestedMs)) {
    return null
  }

  return (
    generateBookingStartTimes(date, venue).find(
      (startTime) => new Date(startTime.startTime).getTime() === requestedMs,
    ) ?? null
  )
}

export function findImmediateBookingStart(
  venue: VenueSettings,
  now = new Date(),
): BookingStartTime | null {
  const start = new Date(Math.ceil(now.getTime() / 60_000) * 60_000)
  const date = getVenueToday(venue, start)
  const opening = zonedDateTimeToUtc(
    date,
    parseTimeToMinutes(venue.openingTime),
    venue.timezone,
  )
  const closing = zonedDateTimeToUtc(
    date,
    parseTimeToMinutes(venue.closingTime),
    venue.timezone,
  )
  const playEnd = new Date(
    start.getTime() + venue.playDurationMinutes * 60_000,
  )
  const cleanupEnd = new Date(
    playEnd.getTime() + venue.cleanupDurationMinutes * 60_000,
  )

  if (
    start.getTime() < opening.getTime() ||
    cleanupEnd.getTime() > closing.getTime()
  ) {
    return null
  }

  const parts = getZonedParts(start, venue.timezone)

  return {
    minutesFromMidnight: parts.hour * 60 + parts.minute,
    startTime: formatZonedIsoString(start, venue.timezone),
    endTime: formatZonedIsoString(playEnd, venue.timezone),
    cleanupEndTime: formatZonedIsoString(cleanupEnd, venue.timezone),
  }
}
