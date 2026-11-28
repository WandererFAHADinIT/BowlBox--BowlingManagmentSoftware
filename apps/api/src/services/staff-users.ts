import {
  Prisma,
  type StaffUser as StaffUserRecord,
} from '@prisma/client'
import type {
  CreateStaffUserRequest,
  StaffUser,
  UpdateStaffUserRequest,
} from '@bowlbox/shared'

import { writeAuditEvent } from '../audit/audit-events.js'
import type { AuthenticatedStaff } from '../auth/types.js'
import { hashPassword } from '../auth/password.js'
import { revokeStaffSessionsForUser } from '../auth/session.js'
import { prisma } from '../db/prisma.js'
import { StaffError } from '../http/staff-error.js'

export function normalizeStaffEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function toStaffUser(user: StaffUserRecord): StaffUser {
  return {
    id: user.id,
    venueId: user.venueId,
    email: user.email,
    displayName: user.displayName,
    role: user.role,
    active: user.active,
    lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    createdAt: user.createdAt.toISOString(),
    updatedAt: user.updatedAt.toISOString(),
  }
}

export async function findStaffUserByEmail(
  email: string,
): Promise<StaffUserRecord | null> {
  return prisma.staffUser.findUnique({
    where: {
      email: normalizeStaffEmail(email),
    },
  })
}

export async function findStaffUserById(
  staffUserId: string,
): Promise<StaffUserRecord | null> {
  return prisma.staffUser.findUnique({
    where: {
      id: staffUserId,
    },
  })
}

export async function listStaffUsers(
  venueId: string,
): Promise<StaffUser[]> {
  const users = await prisma.staffUser.findMany({
    where: {
      venueId,
    },
    orderBy: [
      {
        displayName: 'asc',
      },
      {
        email: 'asc',
      },
    ],
  })

  return users.map(toStaffUser)
}

interface CreateStaffUserInput {
  venueId: string
  actor: AuthenticatedStaff
  request: CreateStaffUserRequest
  ipAddress?: string | null
}

export async function createStaffUser({
  venueId,
  actor,
  request,
  ipAddress,
}: CreateStaffUserInput): Promise<StaffUser> {
  const email = normalizeStaffEmail(request.email)
  const passwordHash = await hashPassword(request.password)

  try {
    const user = await prisma.$transaction(async (transaction) => {
      const created = await transaction.staffUser.create({
        data: {
          venueId,
          email,
          displayName: request.displayName,
          passwordHash,
          role: request.role,
        },
      })

      await writeAuditEvent(transaction, {
        venueId,
        actorStaffId: actor.user.id,
        actorRole: actor.user.role,
        action: 'staff.user_created',
        entityType: 'StaffUser',
        entityId: created.id,
        details: {
          role: created.role,
        },
        ipAddress,
      })

      return created
    })

    return toStaffUser(user)
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new StaffError(
        'email_in_use',
        409,
        'A staff account with that email already exists.',
      )
    }

    throw error
  }
}

interface UpdateStaffUserInput {
  venueId: string
  actor: AuthenticatedStaff
  staffUserId: string
  request: UpdateStaffUserRequest
  ipAddress?: string | null
}

export async function updateStaffUser({
  venueId,
  actor,
  staffUserId,
  request,
  ipAddress,
}: UpdateStaffUserInput): Promise<StaffUser> {
  const passwordHash = request.password
    ? await hashPassword(request.password)
    : undefined
  const revokeSessions =
    request.password !== undefined || request.active === false

  const updated = await prisma.$transaction(async (transaction) => {
    await transaction.$executeRaw`
      SELECT pg_advisory_xact_lock(hashtext(${venueId}))
    `

    const target = await transaction.staffUser.findFirst({
      where: {
        id: staffUserId,
        venueId,
      },
    })

    if (!target) {
      throw new StaffError(
        'staff_user_not_found',
        404,
        'The staff account does not exist.',
      )
    }

    const nextRole = request.role ?? target.role
    const nextActive = request.active ?? target.active

    if (target.id === actor.user.id && nextActive === false) {
      throw new StaffError(
        'cannot_deactivate_self',
        409,
        'You cannot deactivate your own staff account.',
      )
    }

    if (
      target.role === 'manager' &&
      target.active &&
      (nextRole !== 'manager' || nextActive === false)
    ) {
      const otherActiveManagers = await transaction.staffUser.count({
        where: {
          venueId,
          role: 'manager',
          active: true,
          id: {
            not: target.id,
          },
        },
      })

      if (otherActiveManagers === 0) {
        throw new StaffError(
          'last_manager_required',
          409,
          'At least one active manager must remain at this venue.',
        )
      }
    }

    const changed: string[] = []

    if (request.displayName !== undefined) {
      changed.push('displayName')
    }

    if (request.role !== undefined && request.role !== target.role) {
      changed.push('role')
    }

    if (request.active !== undefined && request.active !== target.active) {
      changed.push('active')
    }

    if (request.password !== undefined) {
      changed.push('password')
    }

    const user = await transaction.staffUser.update({
      where: {
        id: target.id,
      },
      data: {
        ...(request.displayName !== undefined
          ? { displayName: request.displayName }
          : {}),
        ...(request.role !== undefined ? { role: request.role } : {}),
        ...(request.active !== undefined ? { active: request.active } : {}),
        ...(passwordHash !== undefined ? { passwordHash } : {}),
      },
    })

    if (revokeSessions) {
      await revokeStaffSessionsForUser(transaction, target.id)
    }

    await writeAuditEvent(transaction, {
      venueId,
      actorStaffId: actor.user.id,
      actorRole: actor.user.role,
      action: 'staff.user_updated',
      entityType: 'StaffUser',
      entityId: target.id,
      details: {
        changed,
        ...(request.role !== undefined ? { role: user.role } : {}),
        ...(request.active !== undefined ? { active: user.active } : {}),
      },
      ipAddress,
    })

    return user
  })

  return toStaffUser(updated)
}
