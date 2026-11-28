/**
 * Generic date/time helpers shared by the venue configuration and booking grid.
 *
 * These helpers deliberately know nothing about React, the API, or the database.
 */

const CALENDAR_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const TIME_OF_DAY_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/
const MIDNIGHT_END_OF_DAY = '24:00'

export interface ZonedParts {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

const formatterCache = new Map<string, Intl.DateTimeFormat>()

function getZonedFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = formatterCache.get(timeZone)
  if (cached) {
    return cached
  }

  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })

  formatterCache.set(timeZone, formatter)
  return formatter
}

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

/**
 * Returns the wall-clock parts of an instant in the requested IANA timezone.
 */
export function getZonedParts(date: Date, timeZone: string): ZonedParts {
  const values: Record<string, string> = {}

  for (const part of getZonedFormatter(timeZone).formatToParts(date)) {
    if (part.type !== 'literal') {
      values[part.type] = part.value
    }
  }

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    // Some ICU versions report midnight as "24" even with hour12: false.
    hour: Number(values.hour) % 24,
    minute: Number(values.minute),
    second: Number(values.second),
  }
}

/**
 * Offset in milliseconds that must be added to UTC to get local time.
 *
 * For Asia/Karachi (UTC+05:00) this returns 18_000_000.
 */
export function getTimeZoneOffsetMs(date: Date, timeZone: string): number {
  const parts = getZonedParts(date, timeZone)
  const wallClockAsUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  )
  const instantWithoutMs = Math.floor(date.getTime() / 1000) * 1000

  return wallClockAsUtc - instantWithoutMs
}

/**
 * Parses a `YYYY-MM-DD` calendar date and rejects impossible dates such as
 * `2026-02-31`.
 */
export function parseCalendarDate(value: string): [number, number, number] {
  const match = CALENDAR_DATE_PATTERN.exec(value)
  if (!match) {
    throw new Error(`Invalid calendar date "${value}". Expected YYYY-MM-DD.`)
  }

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const check = new Date(Date.UTC(year, month - 1, day))

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date "${value}".`)
  }

  return [year, month, day]
}

/**
 * Parses a `HH:MM` time into minutes from midnight.
 *
 * `24:00` is accepted for closing times and returns 1440.
 */
export function parseTimeToMinutes(value: string): number {
  if (value === MIDNIGHT_END_OF_DAY) {
    return 24 * 60
  }

  if (!TIME_OF_DAY_PATTERN.test(value)) {
    throw new Error(`Invalid time of day "${value}". Expected HH:MM.`)
  }

  const hours = Number(value.slice(0, 2))
  const minutes = Number(value.slice(3, 5))

  return hours * 60 + minutes
}

/**
 * Converts a calendar date plus minutes from midnight in an IANA timezone into
 * an exact UTC instant.
 */
export function zonedDateTimeToUtc(
  calendarDate: string,
  minutesFromMidnight: number,
  timeZone: string,
): Date {
  const [year, month, day] = parseCalendarDate(calendarDate)
  const hours = Math.floor(minutesFromMidnight / 60)
  const minutes = minutesFromMidnight % 60
  const utcGuess = Date.UTC(year, month - 1, day, hours, minutes, 0, 0)

  let offset = getTimeZoneOffsetMs(new Date(utcGuess), timeZone)
  let utcTime = utcGuess - offset
  offset = getTimeZoneOffsetMs(new Date(utcTime), timeZone)
  utcTime = utcGuess - offset

  return new Date(utcTime)
}

/**
 * Formats an instant as an ISO 8601 string using the wall-clock time and offset
 * of the requested timezone, for example `2026-11-10T10:00:00+05:00`.
 */
export function formatZonedIsoString(date: Date, timeZone: string): string {
  const parts = getZonedParts(date, timeZone)
  const offsetMs = getTimeZoneOffsetMs(date, timeZone)
  const sign = offsetMs >= 0 ? '+' : '-'
  const absoluteOffsetMinutes = Math.abs(offsetMs) / 60_000
  const offsetHours = pad(Math.floor(absoluteOffsetMinutes / 60))
  const offsetMinutes = pad(Math.floor(absoluteOffsetMinutes % 60))

  return (
    `${parts.year}-${pad(parts.month)}-${pad(parts.day)}` +
    `T${pad(parts.hour)}:${pad(parts.minute)}:${pad(parts.second)}` +
    `${sign}${offsetHours}:${offsetMinutes}`
  )
}
