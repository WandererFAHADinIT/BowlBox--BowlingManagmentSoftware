import { z } from 'zod'

import { isoDateTimeSchema } from './common.ts'
import { laneSchema, laneStatusSchema } from './venue.ts'

export const laneBlockReasons = ['cleaning', 'maintenance'] as const

export const laneBlockReasonSchema = z.enum(laneBlockReasons)

export type LaneBlockReason = z.infer<typeof laneBlockReasonSchema>

export const laneEffectiveStates = [
  'inactive',
  'maintenance',
  'cleaning',
  'occupied',
  'available',
] as const

export const laneEffectiveStateSchema = z.enum(laneEffectiveStates)

export type LaneEffectiveState = z.infer<typeof laneEffectiveStateSchema>

export const staffLaneBlockSchema = z.object({
  id: z.uuid(),
  venueId: z.string().min(1),
  laneId: z.string().min(1),
  reason: laneBlockReasonSchema,
  startAt: isoDateTimeSchema,
  endAt: isoDateTimeSchema,
  note: z.string().nullable(),
  createdByStaffId: z.uuid(),
  createdByDisplayName: z.string().min(1),
  createdAt: isoDateTimeSchema,
  endedByStaffId: z.uuid().nullable(),
  endedByDisplayName: z.string().nullable(),
  endedAt: isoDateTimeSchema.nullable(),
})

export type StaffLaneBlock = z.infer<typeof staffLaneBlockSchema>

export const staffLaneSchema = laneSchema.extend({
  effectiveState: laneEffectiveStateSchema,
  activeBlock: staffLaneBlockSchema.nullable(),
  upcomingBlocks: z.array(staffLaneBlockSchema),
})

export type StaffLane = z.infer<typeof staffLaneSchema>

export const staffLaneListResponseSchema = z.object({
  lanes: z.array(staffLaneSchema),
})

export type StaffLaneListResponse = z.infer<
  typeof staffLaneListResponseSchema
>

export const createLaneBlockRequestSchema = z
  .object({
    reason: laneBlockReasonSchema,
    startAt: isoDateTimeSchema,
    endAt: isoDateTimeSchema,
    note: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((value, context) => {
    if (new Date(value.endAt).getTime() <= new Date(value.startAt).getTime()) {
      context.addIssue({
        code: 'custom',
        path: ['endAt'],
        message: 'Block end time must be after its start time.',
      })
    }
  })

export type CreateLaneBlockRequest = z.infer<
  typeof createLaneBlockRequestSchema
>

export const updateLaneStatusRequestSchema = z.object({
  status: laneStatusSchema,
})

export type UpdateLaneStatusRequest = z.infer<
  typeof updateLaneStatusRequestSchema
>
