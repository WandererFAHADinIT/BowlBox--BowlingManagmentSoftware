import type { Prisma } from '@prisma/client'
import { venueSettingsSchema, type VenueSettings } from '@bowlbox/shared'

import { env } from '../config/env.js'
import { prisma } from '../db/prisma.js'

export const venueInclude = {
  lanes: {
    orderBy: {
      number: 'asc',
    },
  },
  shoeInventories: true,
} satisfies Prisma.VenueInclude

export type VenueRecord = Prisma.VenueGetPayload<{
  include: typeof venueInclude
}>

export async function findVenueById(venueId: string): Promise<VenueRecord | null> {
  return prisma.venue.findUnique({
    where: {
      id: venueId,
    },
    include: venueInclude,
  })
}

export async function findDemoVenue(): Promise<VenueRecord | null> {
  return findVenueById(env.demoVenueId)
}

export function toVenueSettings(venue: VenueRecord): VenueSettings {
  const shoeSizes = [...venue.shoeInventories]
    .sort((left, right) => left.size.localeCompare(right.size, undefined, { numeric: true }))
    .map((shoeSize) => ({
      size: shoeSize.size,
      inStock: Math.max(
        0,
        shoeSize.totalQuantity -
          shoeSize.reservedQuantity -
          shoeSize.checkedOutQuantity -
          shoeSize.damagedQuantity,
      ),
    }))

  return venueSettingsSchema.parse({
    id: venue.id,
    name: venue.name,
    timezone: venue.timezone,
    lanes: venue.lanes.map((lane) => ({
      id: lane.id,
      number: lane.number,
      name: lane.name,
      status: lane.status,
    })),
    openingTime: venue.openingTime,
    closingTime: venue.closingTime,
    playDurationMinutes: venue.playDurationMinutes,
    cleanupDurationMinutes: venue.cleanupDurationMinutes,
    bookingIntervalMinutes: venue.bookingIntervalMinutes,
    bookingWindowDays: venue.bookingWindowDays,
    holdDurationMinutes: venue.holdDurationMinutes,
    maxBowlersPerLane: venue.maxBowlersPerLane,
    currency: venue.currency,
    pricing: {
      currency: venue.currency,
      lanePerSessionMinor: venue.lanePriceMinor,
      shoeRentalPerPairMinor: venue.shoeRentalPerPairMinor,
    },
    shoeSizes,
  })
}
