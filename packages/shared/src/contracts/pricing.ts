import { z } from 'zod'

import { currencyCodeSchema } from './common.ts'

export const priceLineItemSchema = z.object({
  label: z.string().min(1),
  quantity: z.number().int().min(1).optional(),
  amountMinor: z.number().int().nonnegative(),
})

export type PriceLineItem = z.infer<typeof priceLineItemSchema>

/**
 * A full price breakdown. Every amount is in minor currency units.
 */
export const priceBreakdownSchema = z.object({
  currency: currencyCodeSchema,
  lineItems: z.array(priceLineItemSchema),
  laneTotalMinor: z.number().int().nonnegative(),
  shoesTotalMinor: z.number().int().nonnegative(),
  totalMinor: z.number().int().nonnegative(),
})

export type PriceBreakdown = z.infer<typeof priceBreakdownSchema>
