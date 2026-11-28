import { z } from 'zod'

/** ISO 4217 currency code, such as `PKR` or `USD`. */
export const currencyCodeSchema = z
  .string()
  .regex(/^[A-Z]{3}$/, 'Currency must be a 3-letter ISO 4217 code.')

export type CurrencyCode = z.infer<typeof currencyCodeSchema>

/** ISO 8601 timestamp that must include a timezone offset (or `Z`). */
export const isoDateTimeSchema = z.iso.datetime({ offset: true })

/** Calendar date without a time component, formatted as `YYYY-MM-DD`. */
export const calendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD.')

/**
 * A monetary amount stored in minor currency units.
 *
 * For example, PKR 2,500.00 is stored as `{ amountMinor: 250000, currency: 'PKR' }`.
 * Never use floating-point currency values in contracts.
 */
export const moneySchema = z.object({
  amountMinor: z.number().int().nonnegative(),
  currency: currencyCodeSchema,
})

export type Money = z.infer<typeof moneySchema>
