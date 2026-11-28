import { z } from 'zod'

/**
 * Field-level validation details, keyed by the request field name.
 */
export const apiErrorDetailsSchema = z.record(z.string(), z.array(z.string()))

export type ApiErrorDetails = z.infer<typeof apiErrorDetailsSchema>

export const apiErrorSchema = z.object({
  code: z.string().min(1),
  message: z.string().min(1),
  details: apiErrorDetailsSchema.optional(),
})

export type ApiError = z.infer<typeof apiErrorSchema>

/**
 * Standard error envelope used by every BowlBox API endpoint.
 */
export const apiErrorResponseSchema = z.object({
  error: apiErrorSchema,
})

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>
