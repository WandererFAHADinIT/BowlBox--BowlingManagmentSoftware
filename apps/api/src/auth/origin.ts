import type { RequestHandler } from 'express'

import { env } from '../config/env.js'
import { sendApiError } from '../http/api-error.js'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

export function isStateChangingMethod(method: string): boolean {
  return !SAFE_METHODS.has(method.toUpperCase())
}

export const requireTrustedOrigin: RequestHandler = (
  request,
  response,
  next,
) => {
  if (!isStateChangingMethod(request.method)) {
    next()
    return
  }

  const origin = request.get('origin')

  if (origin === undefined || origin.trim() === '') {
    sendApiError(
      response,
      403,
      'origin_required',
      'State-changing staff requests must include an Origin header.',
    )
    return
  }

  const isTrusted =
    origin === env.trustedWebOrigin ||
    (env.nodeEnv !== 'production' &&
      (origin === 'http://localhost:5173' || origin === 'http://localhost:5174'))

  if (!isTrusted) {
    sendApiError(
      response,
      403,
      'untrusted_origin',
      'The request Origin is not trusted.',
    )
    return
  }

  next()
}
