import { demoVenue, parseTimeToMinutes } from '@bowlbox/shared'

import { formatCurrency, formatTimeLabel } from '../../booking/format.ts'

/**
 * Venue facts shown on the landing page, derived from the shared venue
 * configuration so the marketing copy can't drift from what booking enforces.
 */
const venue = demoVenue
const opening = parseTimeToMinutes(venue.openingTime)
const closing = parseTimeToMinutes(venue.closingTime)
const sessionBlock = venue.playDurationMinutes + venue.cleanupDurationMinutes
const sizes = venue.shoeSizes.map((s) => s.size)

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten']
/** Spells small counts out ("four lanes"), falling back to digits. */
export const spell = (n: number) => WORDS[n] ?? String(n)

const clockLabel = (minutes: number) => (minutes % 1440 === 0 ? 'Midnight' : formatTimeLabel(minutes))

export const venueFacts = {
  laneCount: venue.lanes.length,
  laneNumbers: venue.lanes.map((lane) => lane.number),
  maxBowlers: venue.maxBowlersPerLane,
  playMinutes: venue.playDurationMinutes,
  resetMinutes: venue.cleanupDurationMinutes,
  startEveryMinutes: venue.bookingIntervalMinutes,
  bookingWindowDays: venue.bookingWindowDays,
  holdMinutes: venue.holdDurationMinutes,
  lanePrice: formatCurrency(venue.pricing.lanePerSessionMinor, venue.currency),
  shoePrice: formatCurrency(venue.pricing.shoeRentalPerPairMinor, venue.currency),
  shoeSizes: sizes.length ? `${sizes[0]}–${sizes[sizes.length - 1]}` : '',
  opens: clockLabel(opening),
  closes: clockLabel(closing),
  lastStart: clockLabel(closing - sessionBlock),
  timezoneLabel: venue.timezone === 'Asia/Karachi' ? 'PKT' : venue.timezone,
  city: 'Karachi, Pakistan',
} as const
