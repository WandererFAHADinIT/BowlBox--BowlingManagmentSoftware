import { venueSettingsSchema, type VenueSettings } from '../contracts/venue.ts'

/**
 * Central demo venue configuration for BowlBox.
 *
 * Every venue-specific value used by the frontend lives here. The configuration
 * is validated at import time so a broken config fails fast instead of showing
 * up as strange behaviour in the UI.
 *
 * All monetary values are stored in minor currency units (paisa for PKR).
 */
export const demoVenue: VenueSettings = venueSettingsSchema.parse({
  id: 'bowlbox-demo',
  name: 'BowlBox Demo Lanes',
  timezone: 'Asia/Karachi',

  lanes: [
    { id: 'lane-1', number: 1, name: 'Lane 1', status: 'active' },
    { id: 'lane-2', number: 2, name: 'Lane 2', status: 'active' },
    { id: 'lane-3', number: 3, name: 'Lane 3', status: 'active' },
    { id: 'lane-4', number: 4, name: 'Lane 4', status: 'active' },
  ],

  openingTime: '10:00',
  closingTime: '24:00',
  playDurationMinutes: 30,
  cleanupDurationMinutes: 5,
  bookingIntervalMinutes: 35,
  bookingWindowDays: 7,

  holdDurationMinutes: 10,
  maxBowlersPerLane: 6,

  currency: 'PKR',
  pricing: {
    currency: 'PKR',
    lanePerSessionMinor: 250_000,
    shoeRentalPerPairMinor: 30_000,
  },

  shoeSizes: [
    { size: '6', inStock: 8 },
    { size: '7', inStock: 12 },
    { size: '8', inStock: 14 },
    { size: '9', inStock: 14 },
    { size: '10', inStock: 12 },
    { size: '11', inStock: 10 },
    { size: '12', inStock: 6 },
    { size: '13', inStock: 4 },
  ],
})
