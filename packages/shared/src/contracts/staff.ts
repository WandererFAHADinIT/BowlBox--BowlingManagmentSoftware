import { z } from 'zod'

import { calendarDateSchema, isoDateTimeSchema } from './common.ts'

export const staffRoles = ['manager', 'receptionist', 'staff'] as const

export type StaffRole = (typeof staffRoles)[number]

export const staffRoleSchema = z.enum(staffRoles)

export const staffPermissions = [
  'staff.view',
  'staff.manage',
  'bookings.view',
  'bookings.manage',
  'bookings.transition',
  'payments.cash',
  'lanes.view',
  'lanes.manage',
  'reports.view',
  'audit.view',
] as const

export type StaffPermission = (typeof staffPermissions)[number]

export const staffPermissionSchema = z.enum(staffPermissions)

export const rolePermissions = {
  manager: staffPermissions,
  receptionist: [
    'staff.view',
    'bookings.view',
    'bookings.manage',
    'bookings.transition',
    'payments.cash',
    'lanes.view',
    'reports.view',
  ],
  staff: ['bookings.view', 'bookings.transition', 'lanes.view'],
} as const satisfies Record<StaffRole, readonly StaffPermission[]>

export function permissionsForRole(
  role: StaffRole,
): readonly StaffPermission[] {
  return rolePermissions[role]
}

export function roleHasPermission(
  role: StaffRole,
  permission: StaffPermission,
): boolean {
  return rolePermissions[role].some((candidate) => candidate === permission)
}

export const staffUserSchema = z.object({
  id: z.uuid(),
  venueId: z.string().min(1),
  email: z.email(),
  displayName: z.string().min(1),
  role: staffRoleSchema,
  active: z.boolean(),
  lastLoginAt: isoDateTimeSchema.nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
})

export type StaffUser = z.infer<typeof staffUserSchema>

export const staffLoginRequestSchema = z.object({
  email: z.email(),
  password: z.string().min(1).max(200),
})

export type StaffLoginRequest = z.infer<typeof staffLoginRequestSchema>

export const staffSessionResponseSchema = z.object({
  user: staffUserSchema,
  permissions: z.array(staffPermissionSchema),
  expiresAt: isoDateTimeSchema,
})

export type StaffSessionResponse = z.infer<typeof staffSessionResponseSchema>

export const staffUserListResponseSchema = z.object({
  users: z.array(staffUserSchema),
})

export type StaffUserListResponse = z.infer<
  typeof staffUserListResponseSchema
>

export const createStaffUserRequestSchema = z.object({
  email: z.email(),
  displayName: z.string().trim().min(1).max(120),
  role: staffRoleSchema,
  password: z.string().min(12).max(200),
})

export type CreateStaffUserRequest = z.infer<
  typeof createStaffUserRequestSchema
>

export const updateStaffUserRequestSchema = z
  .object({
    displayName: z.string().trim().min(1).max(120).optional(),
    role: staffRoleSchema.optional(),
    active: z.boolean().optional(),
    password: z.string().min(12).max(200).optional(),
  })
  .refine(
    (value) =>
      value.displayName !== undefined ||
      value.role !== undefined ||
      value.active !== undefined ||
      value.password !== undefined,
    {
      message: 'Provide at least one field to update.',
    },
  )

export type UpdateStaffUserRequest = z.infer<
  typeof updateStaffUserRequestSchema
>

export const auditEventSchema = z.object({
  id: z.uuid(),
  venueId: z.string().min(1),
  actorStaffId: z.uuid().nullable(),
  actorDisplayName: z.string().nullable().optional(),
  actorRole: staffRoleSchema.nullable(),
  action: z.string().min(1),
  entityType: z.string().min(1),
  entityId: z.string().min(1).nullable(),
  details: z.record(z.string(), z.unknown()),
  createdAt: isoDateTimeSchema,
})

export type AuditEvent = z.infer<typeof auditEventSchema>

export const auditEventQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  startDate: calendarDateSchema.optional(),
  endDate: calendarDateSchema.optional(),
  action: z.string().trim().min(1).max(100).optional(),
  entityType: z.string().trim().min(1).max(50).optional(),
  actorStaffId: z.uuid().optional(),
})

export type AuditEventQuery = z.infer<typeof auditEventQuerySchema>

export const auditEventListResponseSchema = z.object({
  events: z.array(auditEventSchema),
  total: z.number().int().nonnegative().optional(),
  page: z.number().int().positive().optional(),
  limit: z.number().int().positive().optional(),
  totalPages: z.number().int().nonnegative().optional(),
})

export type AuditEventListResponse = z.infer<
  typeof auditEventListResponseSchema
>
