import type { VenueSettings } from '@bowlbox/shared'

import type { BookingPrice } from './types.ts'

export function calculateBookingPrice(
  venue: VenueSettings,
  partySize: number,
  shoeRental: boolean,
): BookingPrice {
  const laneMinor = venue.pricing.lanePerSessionMinor
  const shoesMinor = shoeRental ? venue.pricing.shoeRentalPerPairMinor * partySize : 0

  return {
    laneMinor,
    shoesMinor,
    totalMinor: laneMinor + shoesMinor,
  }
}
