import { getZonedParts } from '@bowlbox/shared'

const currencyFormatters = new Map<string, Intl.NumberFormat>()

const timeFormatter = new Intl.DateTimeFormat('en-US', {
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'UTC',
})

function getCurrencyFormatter(currency: string): Intl.NumberFormat {
  const cached = currencyFormatters.get(currency)

  if (cached) {
    return cached
  }

  const formatter = new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    currencyDisplay: 'code',
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })

  currencyFormatters.set(currency, formatter)

  return formatter
}

/** Formats a minor-unit amount, for example `250_000` PKR as `PKR 2,500`. */
export function formatCurrency(amountMinor: number, currency: string): string {
  return getCurrencyFormatter(currency).format(amountMinor / 100)
}

/** Formats minutes from midnight as a 12-hour clock time. */
export function formatTimeLabel(minutesFromMidnight: number): string {
  const normalized = ((minutesFromMidnight % 1440) + 1440) % 1440
  const hours = Math.floor(normalized / 60)
  const minutes = normalized % 60

  return timeFormatter.format(new Date(Date.UTC(2000, 0, 1, hours, minutes)))
}

export function formatTimeRange(startMinutes: number, durationMinutes: number): string {
  return `${formatTimeLabel(startMinutes)} – ${formatTimeLabel(startMinutes + durationMinutes)}`
}

function zonedMinutes(isoDateTime: string, timezone: string): number {
  const parts = getZonedParts(new Date(isoDateTime), timezone)

  return parts.hour * 60 + parts.minute
}

export function formatIsoTimeRange(
  startIso: string,
  endIso: string,
  timezone: string,
): string {
  return `${formatTimeLabel(zonedMinutes(startIso, timezone))} – ${formatTimeLabel(
    zonedMinutes(endIso, timezone),
  )}`
}
