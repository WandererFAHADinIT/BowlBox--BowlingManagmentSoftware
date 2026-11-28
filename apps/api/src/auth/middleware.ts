import type { RequestHandler } from 'express'
import {
  permissionsForRole,
  roleHasPermission,
  type StaffPermission,
} from '@bowlbox/shared'

import {
  loadActiveStaffSession,
  readSessionToken,
} from './session.js'
import { sendApiError } from '../http/api-error.js'

export const requireStaffSession: RequestHandler = async (
  request,
  response,
  next,
) => {
  try {
    const token = readSessionToken(request.headers.cookie)

    if (!token) {
      sendApiError(
        response,
        401,
        'authentication_required',
        'Sign in with a staff account to continue.',
      )
      return
    }

    const session = await loadActiveStaffSession(token)

    if (!session) {
      sendApiError(
        response,
        401,
        'authentication_required',
        'Your staff session is invalid or has expired.',
      )
      return
    }

    request.staff = {
      sessionId: session.id,
      expiresAt: session.expiresAt,
      user: {
        id: session.user.id,
        venueId: session.user.venueId,
        email: session.user.email,
        displayName: session.user.displayName,
        role: session.user.role,
        active: session.user.active,
      },
      permissions: permissionsForRole(session.user.role),
    }

    next()
  } catch (error) {
    next(error)
  }
}

export function requirePermission(
  permission: StaffPermission,
): RequestHandler {
  return (request, response, next) => {
    const staff = request.staff

    if (!staff) {
      sendApiError(
        response,
        401,
        'authentication_required',
        'Sign in with a staff account to continue.',
      )
      return
    }

    if (!roleHasPermission(staff.user.role, permission)) {
      sendApiError(
        response,
        403,
        'forbidden',
        'Your staff role does not allow this action.',
      )
      return
    }

    next()
  }
}
