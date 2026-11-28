import {
  Prisma,
  type AuditEvent as AuditEventRecord,
  type PrismaClient,
} from '@prisma/client'
import {
  zonedDateTimeToUtc,
  type AuditEvent,
  type StaffRole,
} from '@bowlbox/shared'

import { prisma } from '../db/prisma.js'

export interface AuditEventInput {
  venueId: string
  actorStaffId?: string | null
  actorRole?: StaffRole | null
  action: string
  entityType: string
  entityId?: string | null
  details?: Record<string, unknown>
  ipAddress?: string | null
}

type AuditWriter = Prisma.TransactionClient | PrismaClient

const SENSITIVE_KEY_PATTERN =
  /(password|token|secret|hash|cookie|auth|credential|key)/i

function sanitizeDetails(
  details: Record<string, unknown>,
): Record<string, unknown> {
  const safe: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(details)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      safe[key] = '[REDACTED]'
    } else if (
      value !== null &&
      typeof value === 'object' &&
      !Array.isArray(value)
    ) {
      safe[key] = sanitizeDetails(value as Record<string, unknown>)
    } else {
      safe[key] = value
    }
  }
  return safe
}

export async function writeAuditEvent(
  client: AuditWriter,
  input: AuditEventInput,
): Promise<AuditEventRecord> {
  return client.auditEvent.create({
    data: {
      venueId: input.venueId,
      actorStaffId: input.actorStaffId ?? null,
      actorRole: input.actorRole ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      details: (input.details ?? {}) as Prisma.InputJsonValue,
      ipAddress: input.ipAddress ?? null,
    },
  })
}

export type AuditEventRecordWithActor = AuditEventRecord & {
  actor?: {
    displayName: string
  } | null
}

export function toAuditEvent(record: AuditEventRecordWithActor): AuditEvent {
  const rawDetails =
    record.details !== null &&
    typeof record.details === 'object' &&
    !Array.isArray(record.details)
      ? (record.details as Record<string, unknown>)
      : {}

  return {
    id: record.id,
    venueId: record.venueId,
    actorStaffId: record.actorStaffId,
    actorDisplayName:
      record.actor?.displayName ?? (record.actorStaffId ? null : 'System'),
    actorRole: record.actorRole,
    action: record.action,
    entityType: record.entityType,
    entityId: record.entityId,
    details: sanitizeDetails(rawDetails),
    createdAt: record.createdAt.toISOString(),
  }
}

export interface ListAuditEventsOptions {
  venueId: string
  page?: number
  limit?: number
  startDate?: string
  endDate?: string
  action?: string
  entityType?: string
  actorStaffId?: string
}

export interface PaginatedAuditEvents {
  events: AuditEvent[]
  total: number
  page: number
  limit: number
  totalPages: number
}

export async function listPaginatedAuditEvents(
  options: ListAuditEventsOptions,
): Promise<PaginatedAuditEvents> {
  const {
    venueId,
    page = 1,
    limit = 50,
    startDate,
    endDate,
    action,
    entityType,
    actorStaffId,
  } = options

  const venue = await prisma.venue.findUnique({
    where: { id: venueId },
    select: { timezone: true },
  })
  const timezone = venue?.timezone ?? 'Asia/Karachi'

  const where: Prisma.AuditEventWhereInput = {
    venueId,
  }

  if (action) {
    where.action = action
  }

  if (entityType) {
    where.entityType = entityType
  }

  if (actorStaffId) {
    where.actorStaffId = actorStaffId
  }

  if (startDate || endDate) {
    where.createdAt = {}
    if (startDate) {
      where.createdAt.gte = zonedDateTimeToUtc(startDate, 0, timezone)
    }
    if (endDate) {
      where.createdAt.lt = zonedDateTimeToUtc(endDate, 24 * 60, timezone)
    }
  }

  const [total, records] = await Promise.all([
    prisma.auditEvent.count({ where }),
    prisma.auditEvent.findMany({
      where,
      include: {
        actor: {
          select: {
            displayName: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
      skip: (page - 1) * limit,
      take: limit,
    }),
  ])

  const totalPages = Math.ceil(total / limit)

  return {
    events: records.map(toAuditEvent),
    total,
    page,
    limit,
    totalPages,
  }
}

export async function listAuditEvents(
  venueId: string,
  limit: number,
): Promise<AuditEvent[]> {
  const result = await listPaginatedAuditEvents({
    venueId,
    limit,
    page: 1,
  })
  return result.events
}
