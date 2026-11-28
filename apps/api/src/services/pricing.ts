import {
  priceBreakdownSchema,
  type PriceBreakdown,
  type PriceLineItem,
  type ShoeSelection,
  type VenueSettings,
} from '@bowlbox/shared'

export interface BookingPriceSnapshot {
  currency: string
  lanePriceMinor: number
  laneSubtotalMinor: number
  shoeRentalUnitPriceMinor: number
  shoeRentalQuantity: number
  shoeRentalSubtotalMinor: number
  totalMinor: number
}

export function createBookingPriceSnapshot(
  venue: VenueSettings,
  shoeSelections: readonly ShoeSelection[],
): BookingPriceSnapshot {
  const shoeRentalQuantity = shoeSelections.reduce(
    (total, selection) => total + selection.quantity,
    0,
  )
  const lanePriceMinor = venue.pricing.lanePerSessionMinor
  const shoeRentalUnitPriceMinor = venue.pricing.shoeRentalPerPairMinor
  const shoeRentalSubtotalMinor =
    shoeRentalQuantity * shoeRentalUnitPriceMinor

  return {
    currency: venue.currency,
    lanePriceMinor,
    laneSubtotalMinor: lanePriceMinor,
    shoeRentalUnitPriceMinor,
    shoeRentalQuantity,
    shoeRentalSubtotalMinor,
    totalMinor: lanePriceMinor + shoeRentalSubtotalMinor,
  }
}

export function priceBreakdownFromSnapshot(
  snapshot: BookingPriceSnapshot,
): PriceBreakdown {
  const lineItems: PriceLineItem[] = [
    {
      label: 'Lane session',
      amountMinor: snapshot.laneSubtotalMinor,
    },
  ]

  if (snapshot.shoeRentalQuantity > 0) {
    lineItems.push({
      label: 'Shoe rental',
      quantity: snapshot.shoeRentalQuantity,
      amountMinor: snapshot.shoeRentalSubtotalMinor,
    })
  }

  return priceBreakdownSchema.parse({
    currency: snapshot.currency,
    lineItems,
    laneTotalMinor: snapshot.laneSubtotalMinor,
    shoesTotalMinor: snapshot.shoeRentalSubtotalMinor,
    totalMinor: snapshot.totalMinor,
  })
}

export function calculatePrice(
  currency: string,
  lanePriceMinor: number,
  shoeRentalPerPairMinor: number,
  shoeSelections: readonly ShoeSelection[],
): PriceBreakdown {
  const shoeRentalQuantity = shoeSelections.reduce(
    (total, selection) => total + selection.quantity,
    0,
  )
  const shoeRentalSubtotalMinor =
    shoeRentalQuantity * shoeRentalPerPairMinor

  return priceBreakdownFromSnapshot({
    currency,
    lanePriceMinor,
    laneSubtotalMinor: lanePriceMinor,
    shoeRentalUnitPriceMinor: shoeRentalPerPairMinor,
    shoeRentalQuantity,
    shoeRentalSubtotalMinor,
    totalMinor: lanePriceMinor + shoeRentalSubtotalMinor,
  })
}

export function calculateBookingPrice(
  venue: VenueSettings,
  shoeSelections: readonly ShoeSelection[],
): PriceBreakdown {
  return priceBreakdownFromSnapshot(
    createBookingPriceSnapshot(venue, shoeSelections),
  )
}
