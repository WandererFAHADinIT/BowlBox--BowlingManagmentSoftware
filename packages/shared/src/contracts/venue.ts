import { z } from 'zod'

import { currencyCodeSchema } from './common.ts'
import { parseTimeToMinutes } from '../time.ts'

export const laneStatusSchema = z.enum(['active', 'inactive', 'maintenance'])

export type LaneStatus = z.infer<typeof laneStatusSchema>

export const laneSchema = z.object({
  id: z.string().min(1),
  number: z.number().int().positive(),
  name: z.string().min(1),
  status: laneStatusSchema,
})

export type Lane = z.infer<typeof laneSchema>

export const shoeSizeSchema = z.object({
  /** Shoe size label as used by the venue, for example `"8"` or `"8.5"`. */
  size: z.string().min(1),
  inStock: z.number().int().nonnegative(),
})

export type ShoeSize = z.infer<typeof shoeSizeSchema>

export const venuePricingSchema = z.object({
  currency: currencyCodeSchema,
  /** Price for one play session (the configured play duration) on a lane. */
  lanePerSessionMinor: z.number().int().nonnegative(),
  /** Price to rent one pair of bowling shoes. */
  shoeRentalPerPairMinor: z.number().int().nonnegative(),
})

export type VenuePricing = z.infer<typeof venuePricingSchema>

const openingTimeSchema = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, 'Opening time must use HH:MM (same day).')

const closingTimeSchema = z
  .string()
  .regex(
    /^(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/,
    'Closing time must use HH:MM or 24:00.',
  )

export const venueSettingsSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    /** IANA timezone identifier, for example `Asia/Karachi`. */
    timezone: z.string().min(1),
    lanes: z.array(laneSchema).min(1),
    openingTime: openingTimeSchema,
    closingTime: closingTimeSchema,
    playDurationMinutes: z.number().int().positive(),
    cleanupDurationMinutes: z.number().int().nonnegative(),
    bookingIntervalMinutes: z.number().int().positive(),
    bookingWindowDays: z.number().int().positive(),
    holdDurationMinutes: z.number().int().positive(),
    maxBowlersPerLane: z.number().int().positive(),
    currency: currencyCodeSchema,
    pricing: venuePricingSchema,
    shoeSizes: z.array(shoeSizeSchema),
  })
  .superRefine((venue, context) => {
    const opening = parseTimeToMinutes(venue.openingTime)
    const closing = parseTimeToMinutes(venue.closingTime)

    if (closing <= opening) {
      context.addIssue({
        code: 'custom',
        path: ['closingTime'],
        message: 'Closing time must be after opening time.',
      })
    }

    if (venue.bookingIntervalMinutes !== venue.playDurationMinutes + venue.cleanupDurationMinutes) {
      context.addIssue({
        code: 'custom',
        path: ['bookingIntervalMinutes'],
        message: 'Booking interval must equal play duration plus cleanup duration.',
      })
    }

    if (closing - opening < venue.bookingIntervalMinutes) {
      context.addIssue({
        code: 'custom',
        path: ['closingTime'],
        message: 'The venue must be open for at least one booking interval.',
      })
    }

    if (venue.pricing.currency !== venue.currency) {
      context.addIssue({
        code: 'custom',
        path: ['pricing', 'currency'],
        message: 'Pricing currency must match the venue currency.',
      })
    }

    const laneNumbers = new Set(venue.lanes.map((lane) => lane.number))
    if (laneNumbers.size !== venue.lanes.length) {
      context.addIssue({
        code: 'custom',
        path: ['lanes'],
        message: 'Lane numbers must be unique.',
      })
    }
  })

export type VenueSettings = z.infer<typeof venueSettingsSchema>
