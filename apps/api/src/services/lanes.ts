import type { Prisma } from '@prisma/client'
import {
  laneBlockingBookingStatuses,
  type CreateLaneBlockRequest,
  type LaneEffectiveState,
  type LaneStatus,
  type StaffLane,
  type StaffLaneBlock,
} from '@bowlbox/shared'

import { writeAuditEvent } from '../audit/audit-events.js'
import type { AuthenticatedStaff } from '../auth/types.js'
import { prisma } from '../db/prisma.js'

export type LaneErrorCode =
  | 'lane_not_found'
  | 'lane_block_not_found'
  | 'lane_block_already_ended'
  | 'lane_block_conflict'
  | 'lane_block_booking_conflict'

export class LaneError extends Error {
  constructor(
    readonly code: LaneErrorCode,
    readonly statusCode: number,
    message: string,
  ) {
    super(message)
    this.name = 'LaneError'
  }
}

export const laneBlockInclude = {
  createdBy: {
    select: {
      displayName: true,
    },
  },
  endedBy: {
    select: {
      displayName: true,
    },
  },
} satisfies Prisma.LaneBlockInclude

export type LaneBlockRecord = Prisma.LaneBlockGetPayload<{
  include: typeof laneBlockInclude
}>

type LaneTransaction = Prisma.TransactionClient

const blockingStatuses = laneBlockingBookingStatuses.filter(
  (status) => status !== 'held',
)

function toStaffLaneBlock(block: LaneBlockRecord): StaffLaneBlock {
  return {
    id: block.id,
    venueId: block.venueId,
    laneId: block.laneId,
    reason: block.reason,
    startAt: block.startAt.toISOString(),
    endAt: block.endAt.toISOString(),
    note: block.note,
    createdByStaffId: block.createdByStaffId,
    createdByDisplayName: block.createdBy.displayName,
    createdAt: block.createdAt.toISOString(),
    endedByStaffId: block.endedByStaffId,
    endedByDisplayName: block.endedBy?.displayName ?? null,
    endedAt: block.endedAt?.toISOString() ?? null,
  }
}

function isBlockActive(
  block: LaneBlockRecord,
  now: Date,
): boolean {
  return block.startAt.getTime() <= now.getTime() &&
    block.endAt.getTime() > now.getTime()
}

function effectiveStateForLane(
  laneStatus: LaneStatus,
  activeBlock: LaneBlockRecord | undefined,
  occupied: boolean,
): LaneEffectiveState {
  if (laneStatus === 'inactive') {
    return 'inactive'
  }

  if (laneStatus === 'maintenance') {
    return 'maintenance'
  }

  if (activeBlock?.reason === 'maintenance') {
    return 'maintenance'
  }

  if (activeBlock?.reason === 'cleaning') {
    return 'cleaning'
  }

  if (occupied) {
    return 'occupied'
  }

  return 'available'
}

export async function listStaffLanes(
  venueId: string,
  now = new Date(),
): Promise<StaffLane[]> {
  const venue = await prisma.venue.findUnique({
    where: {
      id: venueId,
    },
    include: {
      lanes: {
        orderBy: {
          number: 'asc',
        },
      },
    },
  })

  if (!venue) {
    return []
  }

  const laneIds = venue.lanes.map((lane) => lane.id)

  if (laneIds.length === 0) {
    return []
  }

  const [blocks, occupancy] = await Promise.all([
    prisma.laneBlock.findMany({
      where: {
        venueId,
        laneId: {
          in: laneIds,
        },
        endedAt: null,
        endAt: {
          gt: now,
        },
      },
      include: laneBlockInclude,
      orderBy: {
        startAt: 'asc',
      },
    }),
    prisma.booking.findMany({
      where: {
        venueId,
        laneId: {
          in: laneIds,
        },
        status: {
          in: ['checked_in', 'in_progress'],
        },
        startAt: {
          lte: now,
        },
        blockEndAt: {
          gt: now,
        },
      },
      select: {
        laneId: true,
      },
    }),
  ])

  const occupiedLaneIds = new Set(
    occupancy.map((booking) => booking.laneId),
  )

  return venue.lanes.map((lane) => {
    const laneBlocks = blocks.filter((block) => block.laneId === lane.id)
    const activeBlock = laneBlocks.find((block) =>
      isBlockActive(block, now),
    )
    const upcomingBlocks = laneBlocks.filter(
      (block) => block.startAt.getTime() > now.getTime(),
    )

    return {
      id: lane.id,
      number: lane.number,
      name: lane.name,
      status: lane.status,
      effectiveState: effectiveStateForLane(
        lane.status,
        activeBlock,
        occupiedLaneIds.has(lane.id),
      ),
      activeBlock: activeBlock ? toStaffLaneBlock(activeBlock) : null,
      upcomingBlocks: upcomingBlocks.map(toStaffLaneBlock),
    }
  })
}

export async function getStaffLane(
  venueId: string,
  laneId: string,
  now = new Date(),
): Promise<StaffLane> {
  const lanes = await listStaffLanes(venueId, now)
  const lane = lanes.find((candidate) => candidate.id === laneId)

  if (!lane) {
    throw new LaneError(
      'lane_not_found',
      404,
      'The lane does not exist at this venue.',
    )
  }

  return lane
}

async function lockLane(
  transaction: LaneTransaction,
  venueId: string,
  laneId: string,
) {
  const rows = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "lanes"
    WHERE "id" = ${laneId}
      AND "venueId" = ${venueId}
    FOR UPDATE
  `

  if (rows.length === 0) {
    throw new LaneError(
      'lane_not_found',
      404,
      'The lane does not exist at this venue.',
    )
  }

  return transaction.lane.findUniqueOrThrow({
    where: {
      id: laneId,
    },
  })
}

interface CreateLaneBlockInput {
  venueId: string
  laneId: string
  actor: AuthenticatedStaff
  request: CreateLaneBlockRequest
  ipAddress?: string | null
  now?: Date
}

export async function createLaneBlock({
  venueId,
  laneId,
  actor,
  request,
  ipAddress,
  now = new Date(),
}: CreateLaneBlockInput): Promise<StaffLaneBlock> {
  const startAt = new Date(request.startAt)
  const endAt = new Date(request.endAt)
  const note = request.note?.trim() || null

  return prisma.$transaction(async (transaction) => {
    const lane = await lockLane(transaction, venueId, laneId)

    const bookingConflict = await transaction.booking.findFirst({
      where: {
        venueId,
        laneId,
        startAt: {
          lt: endAt,
        },
        blockEndAt: {
          gt: startAt,
        },
        OR: [
          {
            status: {
              in: blockingStatuses,
            },
          },
          {
            status: 'held',
            holdExpiresAt: {
              gt: now,
            },
          },
        ],
      },
      select: {
        id: true,
      },
    })

    if (bookingConflict) {
      throw new LaneError(
        'lane_block_booking_conflict',
        409,
        'The lane has a booking during that time range.',
      )
    }

    const blockConflict = await transaction.laneBlock.findFirst({
      where: {
        venueId,
        laneId,
        endedAt: null,
        startAt: {
          lt: endAt,
        },
        endAt: {
          gt: startAt,
        },
      },
      select: {
        id: true,
      },
    })

    if (blockConflict) {
      throw new LaneError(
        'lane_block_conflict',
        409,
        'The lane already has a block during that time range.',
      )
    }

    const block = await transaction.laneBlock.create({
      data: {
        venueId,
        laneId,
        reason: request.reason,
        startAt,
        endAt,
        note,
        createdByStaffId: actor.user.id,
      },
      include: laneBlockInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'lane.block_created',
      entityType: 'LaneBlock',
      entityId: block.id,
      details: {
        laneId,
        laneNumber: lane.number,
        reason: block.reason,
        startAt: block.startAt.toISOString(),
        endAt: block.endAt.toISOString(),
        note: block.note,
      },
      ipAddress,
    })

    return toStaffLaneBlock(block)
  })
}

interface EndLaneBlockInput {
  venueId: string
  laneId: string
  blockId: string
  actor: AuthenticatedStaff
  ipAddress?: string | null
  now?: Date
}

export async function endLaneBlock({
  venueId,
  laneId,
  blockId,
  actor,
  ipAddress,
  now = new Date(),
}: EndLaneBlockInput): Promise<StaffLaneBlock> {
  return prisma.$transaction(async (transaction) => {
    const lane = await lockLane(transaction, venueId, laneId)
    const block = await transaction.laneBlock.findFirst({
      where: {
        id: blockId,
        venueId,
        laneId,
      },
      include: laneBlockInclude,
    })

    if (!block) {
      throw new LaneError(
        'lane_block_not_found',
        404,
        'The lane block does not exist.',
      )
    }

    if (block.endedAt) {
      throw new LaneError(
        'lane_block_already_ended',
        409,
        'The lane block has already ended.',
      )
    }

    const ended = await transaction.laneBlock.update({
      where: {
        id: block.id,
      },
      data: {
        endedAt: now,
        endedByStaffId: actor.user.id,
      },
      include: laneBlockInclude,
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'lane.block_ended',
      entityType: 'LaneBlock',
      entityId: ended.id,
      details: {
        laneId,
        laneNumber: lane.number,
        reason: ended.reason,
        startAt: ended.startAt.toISOString(),
        scheduledEndAt: ended.endAt.toISOString(),
        endedAt: now.toISOString(),
      },
      ipAddress,
    })

    return toStaffLaneBlock(ended)
  })
}

interface UpdateLaneStatusInput {
  venueId: string
  laneId: string
  status: LaneStatus
  actor: AuthenticatedStaff
  ipAddress?: string | null
  now?: Date
}

export async function updateLaneStatus({
  venueId,
  laneId,
  status,
  actor,
  ipAddress,
  now = new Date(),
}: UpdateLaneStatusInput): Promise<StaffLane> {
  await prisma.$transaction(async (transaction) => {
    const lane = await lockLane(transaction, venueId, laneId)

    if (lane.status === status) {
      return
    }

    const updated = await transaction.lane.update({
      where: {
        id: lane.id,
      },
      data: {
        status,
      },
    })

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'lane.status_changed',
      entityType: 'Lane',
      entityId: lane.id,
      details: {
        laneNumber: lane.number,
        previousStatus: lane.status,
        status: updated.status,
      },
      ipAddress,
    })
  })

  return getStaffLane(venueId, laneId, now)
}
