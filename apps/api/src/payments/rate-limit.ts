import { createHash } from 'node:crypto'
import type { Request, Response, NextFunction } from 'express'
import { sendApiError } from '../http/api-error.js'

const IP_WINDOW_MS = 60_000
const MAX_REQUESTS_PER_IP = 60

const TOKEN_WINDOW_MS = 60_000
const MAX_REQUESTS_PER_TOKEN = 20

const BOOKING_WINDOW_MS = 10 * 60_000
const MAX_MUTATION_PER_BOOKING = 10

interface AttemptLog {
  timestamps: number[]
}

const ipAttempts = new Map<string, AttemptLog>()
const tokenAttempts = new Map<string, AttemptLog>()
const bookingAttempts = new Map<string, AttemptLog>()

export function tokenFingerprint(token: string): string {
  return createHash('sha256').update(token.trim()).digest('hex')
}

function checkAndRecord(
  map: Map<string, AttemptLog>,
  key: string,
  maxAllowed: number,
  windowMs: number,
  now: number,
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  let entry = map.get(key)
  if (!entry) {
    entry = { timestamps: [] }
    map.set(key, entry)
  }

  // Filter timestamps outside window
  entry.timestamps = entry.timestamps.filter((ts) => now - ts < windowMs)

  if (entry.timestamps.length >= maxAllowed) {
    const oldest = entry.timestamps[0] ?? now
    const retryAfterMs = Math.max(1_000, windowMs - (now - oldest))
    return {
      allowed: false,
      retryAfterSeconds: Math.ceil(retryAfterMs / 1_000),
    }
  }

  entry.timestamps.push(now)
  return { allowed: true }
}

export function checkWalkInTokenRateLimit(
  ip: string,
  token: string,
  now = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const ipCheck = checkAndRecord(
    ipAttempts,
    ip,
    MAX_REQUESTS_PER_IP,
    IP_WINDOW_MS,
    now,
  )
  if (!ipCheck.allowed) {
    return ipCheck
  }

  const fingerprint = tokenFingerprint(token)
  return checkAndRecord(
    tokenAttempts,
    fingerprint,
    MAX_REQUESTS_PER_TOKEN,
    TOKEN_WINDOW_MS,
    now,
  )
}

export function checkWalkInBookingMutationRateLimit(
  bookingId: string,
  now = Date.now(),
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  return checkAndRecord(
    bookingAttempts,
    bookingId,
    MAX_MUTATION_PER_BOOKING,
    BOOKING_WINDOW_MS,
    now,
  )
}

export function walkInTokenRateLimitMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const token = Array.isArray(request.params.token)
    ? request.params.token[0] ?? ''
    : request.params.token ?? ''

  if (!token) {
    next()
    return
  }

  const clientIp = request.ip || request.socket.remoteAddress || 'unknown'
  const check = checkWalkInTokenRateLimit(clientIp, token)

  if (!check.allowed) {
    response.set('Retry-After', String(check.retryAfterSeconds))
    sendApiError(
      response,
      429,
      'too_many_requests',
      'Too many requests for this payment link. Please try again later.',
      {
        retryAfter: [`Try again in ${check.retryAfterSeconds} seconds.`],
      },
    )
    return
  }

  next()
}

export function resetWalkInPaymentRateLimits(): void {
  ipAttempts.clear()
  tokenAttempts.clear()
  bookingAttempts.clear()
}
