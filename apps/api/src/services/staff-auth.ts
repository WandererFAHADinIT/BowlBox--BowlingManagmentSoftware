import {
  permissionsForRole,
  type StaffSessionResponse,
} from '@bowlbox/shared'

import { writeAuditEvent } from '../audit/audit-events.js'
import {
  consumePasswordWork,
  verifyPassword,
} from '../auth/password.js'
import {
  createSessionToken,
  hashSessionToken,
  sessionExpiryFromNow,
} from '../auth/session.js'
import { prisma } from '../db/prisma.js'
import { StaffError } from '../http/staff-error.js'
import {
  findStaffUserByEmail,
  toStaffUser,
} from './staff-users.js'

export interface StaffLoginResult extends StaffSessionResponse {
  token: string
}

interface LoginStaffInput {
  email: string
  password: string
  ipAddress?: string | null
  now?: Date
}

export async function loginStaff({
  email,
  password,
  ipAddress,
  now = new Date(),
}: LoginStaffInput): Promise<StaffLoginResult> {
  const user = await findStaffUserByEmail(email)

  if (!user) {
    await consumePasswordWork(password)
    throw new StaffError(
      'invalid_credentials',
      401,
      'The email or password is incorrect.',
    )
  }

  const passwordMatches = await verifyPassword(
    password,
    user.passwordHash,
  )

  if (!passwordMatches || !user.active) {
    throw new StaffError(
      'invalid_credentials',
      401,
      'The email or password is incorrect.',
    )
  }

  const token = createSessionToken()
  const tokenHash = hashSessionToken(token)
  const expiresAt = sessionExpiryFromNow(now)

  const result = await prisma.$transaction(async (transaction) => {
    const session = await transaction.staffSession.create({
      data: {
        staffUserId: user.id,
        tokenHash,
        expiresAt,
        lastSeenAt: now,
      },
    })

    const updatedUser = await transaction.staffUser.update({
      where: {
        id: user.id,
      },
      data: {
        lastLoginAt: now,
      },
    })

    await writeAuditEvent(transaction, {
      venueId: user.venueId,
      actorStaffId: user.id,
      actorRole: user.role,
      action: 'staff.login',
      entityType: 'StaffSession',
      entityId: session.id,
      details: {
        method: 'password',
      },
      ipAddress,
    })

    return {
      sessionId: session.id,
      user: updatedUser,
    }
  })

  return {
    token,
    user: toStaffUser(result.user),
    permissions: [...permissionsForRole(result.user.role)],
    expiresAt: expiresAt.toISOString(),
  }
}

interface LogoutStaffInput {
  token: string | null
  ipAddress?: string | null
  now?: Date
}

export async function logoutStaff({
  token,
  ipAddress,
  now = new Date(),
}: LogoutStaffInput): Promise<void> {
  if (!token) {
    return
  }

  const tokenHash = hashSessionToken(token)

  await prisma.$transaction(async (transaction) => {
    const session = await transaction.staffSession.findUnique({
      where: {
        tokenHash,
      },
      include: {
        user: true,
      },
    })

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= now.getTime() ||
      !session.user.active
    ) {
      return
    }

    const revoked = await transaction.staffSession.updateMany({
      where: {
        id: session.id,
        revokedAt: null,
      },
      data: {
        revokedAt: now,
      },
    })

    if (revoked.count === 0) {
      return
    }

    await writeAuditEvent(transaction, {
      venueId: session.user.venueId,
      actorStaffId: session.user.id,
      actorRole: session.user.role,
      action: 'staff.logout',
      entityType: 'StaffSession',
      entityId: session.id,
      details: {},
      ipAddress,
    })
  })
}
