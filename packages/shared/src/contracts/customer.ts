import { z } from 'zod'

export const guestCustomerSchema = z.object({
  firstName: z.string().trim().min(1).max(80),
  lastName: z.string().trim().min(1).max(80),
  email: z.email(),
  phone: z.string().trim().min(5).max(30),
})

export type GuestCustomer = z.infer<typeof guestCustomerSchema>

/**
 * An optional shoe rental selection. Each entry is one shoe size and how many
 * pairs of that size the booking needs.
 */
export const shoeSelectionSchema = z.object({
  size: z.string().min(1),
  quantity: z.number().int().min(1),
})

export type ShoeSelection = z.infer<typeof shoeSelectionSchema>
