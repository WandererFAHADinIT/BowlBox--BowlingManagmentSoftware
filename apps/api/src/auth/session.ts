import { createHash, randomBytes } from 'node:crypto'

import { Prisma } from '@prisma/client'
import type { Response } from 'express'

import { env } from '../config/env.js'
import { prisma } from '../db/prisma.js'

export const STAFF_SESSION_COOKIE = 'bowlbox_staff_session'
export const STAFF_SESSION_COOKIE_PATH = '/api/staff'
const SESSION_TOUCH_INTERVAL_MS = 5 * 60_000

export const staffSessionInclude = {
  user: true,
} satisfies Prisma.StaffSessionInclude

export type StaffSessionRecord = Prisma.StaffSessionGetPayload<{
  include: typeof staffSessionInclude
}>

export function sessionExpiryFromNow(now = new Date()): Date {
  return new Date(
    now.getTime() + env.staffSessionTtlMinutes * 60_000,
  )
}

export function createSessionToken(): string {
  return randomBytes(32).toString('base64url')
}

export function hashSessionToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function readSessionToken(
  cookieHeader: string | undefined,
): string | null {
  if (!cookieHeader) {
    return null
  }

  for (const part of cookieHeader.split(';')) {
    const separator = part.indexOf('=')

    if (separator === -1) {
      continue
    }

    const name = part.slice(0, separator).trim()

    if (name !== STAFF_SESSION_COOKIE) {
      continue
    }

    const rawValue = part.slice(separator + 1).trim()

    if (!rawValue) {
      return null
    }

    try {
      return decodeURIComponent(rawValue)
    } catch {
      return null
    }
  }

  return null
}

export function setStaffSessionCookie(
  response: Response,
  token: string,
  expiresAt: Date,
): void {
  response.cookie(STAFF_SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    expires: expiresAt,
    path: STAFF_SESSION_COOKIE_PATH,
  })
}

export function clearStaffSessionCookie(response: Response): void {
  response.clearCookie(STAFF_SESSION_COOKIE, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.nodeEnv === 'production',
    path: STAFF_SESSION_COOKIE_PATH,
  })
}

export async function loadActiveStaffSession(
  token: string,
  now = new Date(),
): Promise<StaffSessionRecord | null> {
  const session = await prisma.staffSession.findUnique({
    where: {
      tokenHash: hashSessionToken(token),
    },
    include: staffSessionInclude,
  })

  if (
    !session ||
    session.revokedAt !== null ||
    session.expiresAt.getTime() <= now.getTime() ||
    !session.user.active
  ) {
    return null
  }

  if (
    now.getTime() - session.lastSeenAt.getTime() >=
    SESSION_TOUCH_INTERVAL_MS
  ) {
    await prisma.staffSession.updateMany({
      where: {
        id: session.id,
        revokedAt: null,
      },
      data: {
        lastSeenAt: now,
      },
    })
  }

  return session
}

export async function revokeStaffSession(
  sessionId: string,
  now = new Date(),
): Promise<void> {
  await prisma.staffSession.updateMany({
    where: {
      id: sessionId,
      revokedAt: null,
    },
    data: {
      revokedAt: now,
    },
  })
}

export async function revokeStaffSessionsForUser(
  transaction: Prisma.TransactionClient,
  staffUserId: string,
  now = new Date(),
): Promise<void> {
  await transaction.staffSession.updateMany({
    where: {
      staffUserId,
      revokedAt: null,
    },
    data: {
      revokedAt: now,
    },
  })
}
