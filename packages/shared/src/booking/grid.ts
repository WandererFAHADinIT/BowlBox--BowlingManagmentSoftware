import type { VenueSettings } from '../contracts/venue.ts'
import { formatZonedIsoString, parseTimeToMinutes, zonedDateTimeToUtc } from '../time.ts'

/**
 * One possible booking start on a given day.
 *
 * Times are ISO 8601 strings with the venue timezone offset, for example
 * `2026-11-10T10:00:00+05:00`.
 */
export interface BookingStartTime {
  minutesFromMidnight: number
  startTime: string
  /** When the play session ends (start + play duration). */
  endTime: string
  /** When cleanup ends and the lane is free again. */
  cleanupEndTime: string
}

/**
 * Generates every daily booking start time for a venue.
 *
 * Starts begin at the venue opening time and step forward by the booking
 * interval. The final start is the latest one whose play and cleanup still fit
 * before closing time. For the demo venue this produces starts from 10:00 until
 * 23:25, with the final cleanup ending at midnight.
 *
 * The calculation is independent of React so it can be reused by the API and
 * tested directly.
 */
export function generateBookingStartTimes(
  calendarDate: string,
  venue: VenueSettings,
): BookingStartTime[] {
  const opening = parseTimeToMinutes(venue.openingTime)
  const closing = parseTimeToMinutes(venue.closingTime)
  const latestStart =
    closing - venue.playDurationMinutes - venue.cleanupDurationMinutes

  if (latestStart < opening) {
    return []
  }

  const starts: BookingStartTime[] = []

  for (
    let minutesFromMidnight = opening;
    minutesFromMidnight <= latestStart;
    minutesFromMidnight += venue.bookingIntervalMinutes
  ) {
    const start = zonedDateTimeToUtc(calendarDate, minutesFromMidnight, venue.timezone)
    const end = zonedDateTimeToUtc(
      calendarDate,
      minutesFromMidnight + venue.playDurationMinutes,
      venue.timezone,
    )
    const cleanupEnd = zonedDateTimeToUtc(
      calendarDate,
      minutesFromMidnight + venue.playDurationMinutes + venue.cleanupDurationMinutes,
      venue.timezone,
    )

    starts.push({
      minutesFromMidnight,
      startTime: formatZonedIsoString(start, venue.timezone),
      endTime: formatZonedIsoString(end, venue.timezone),
      cleanupEndTime: formatZonedIsoString(cleanupEnd, venue.timezone),
    })
  }

  return starts
}
