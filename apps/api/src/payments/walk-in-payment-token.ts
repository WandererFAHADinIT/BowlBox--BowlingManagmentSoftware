import {
  createHmac,
  timingSafeEqual,
} from 'node:crypto'

import { env } from '../config/env.js'

const TOKEN_VERSION = 'v1'
const TOKEN_LIFETIME_MS = 24 * 60 * 60 * 1000

export interface WalkInPaymentTokenPayload {
  bookingId: string
  expiresAt: Date
}

function sign(encodedPayload: string): string {
  return createHmac('sha256', env.walkInPaymentTokenSecret)
    .update(encodedPayload)
    .digest('base64url')
}

export function walkInPaymentTokenExpiry(
  _blockEndAt: Date,
  now = new Date(),
): Date {
  return new Date(now.getTime() + TOKEN_LIFETIME_MS)
}

export function createWalkInPaymentToken(
  bookingId: string,
  expiresAt: Date,
): string {
  const payload = [
    TOKEN_VERSION,
    bookingId,
    String(expiresAt.getTime()),
  ].join('.')
  const encodedPayload = Buffer.from(payload, 'utf8').toString(
    'base64url',
  )

  return `${encodedPayload}.${sign(encodedPayload)}`
}

export function readWalkInPaymentToken(
  token: string,
  now = new Date(),
): WalkInPaymentTokenPayload | null {
  const [encodedPayload, signature, extra] = token.split('.')

  if (!encodedPayload || !signature || extra !== undefined) {
    return null
  }

  const expectedSignature = Buffer.from(
    sign(encodedPayload),
    'utf8',
  )
  const providedSignature = Buffer.from(signature, 'utf8')

  if (
    expectedSignature.length !== providedSignature.length ||
    !timingSafeEqual(expectedSignature, providedSignature)
  ) {
    return null
  }

  let payload: string

  try {
    payload = Buffer.from(encodedPayload, 'base64url').toString(
      'utf8',
    )
  } catch {
    return null
  }

  const [version, bookingId, expiresAtRaw, extraPayloadPart] =
    payload.split('.')

  if (
    version !== TOKEN_VERSION ||
    !bookingId ||
    !expiresAtRaw ||
    extraPayloadPart !== undefined
  ) {
    return null
  }

  const expiresAtMs = Number(expiresAtRaw)

  if (
    !Number.isSafeInteger(expiresAtMs) ||
    expiresAtMs <= now.getTime()
  ) {
    return null
  }

  return {
    bookingId,
    expiresAt: new Date(expiresAtMs),
  }
}
