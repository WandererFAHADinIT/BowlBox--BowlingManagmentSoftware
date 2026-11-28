import { Router } from 'express'
import {
  staffLoginRequestSchema,
  staffSessionResponseSchema,
} from '@bowlbox/shared'

import { requireStaffSession } from '../auth/middleware.js'
import {
  checkLoginRateLimit,
  clearLoginRateLimit,
  loginRateLimitKey,
  recordFailedLogin,
} from '../auth/login-rate-limit.js'
import {
  clearStaffSessionCookie,
  readSessionToken,
  setStaffSessionCookie,
} from '../auth/session.js'
import { sendApiError, validationDetails } from '../http/api-error.js'
import { StaffError } from '../http/staff-error.js'
import { loginStaff, logoutStaff } from '../services/staff-auth.js'
import {
  findStaffUserById,
  toStaffUser,
} from '../services/staff-users.js'

export const staffAuthRouter = Router()

function clientIp(remoteAddress: string | undefined): string {
  return remoteAddress ?? 'unknown'
}

staffAuthRouter.post('/login', async (request, response, next) => {
  try {
    const parsedRequest = staffLoginRequestSchema.safeParse(request.body)

    if (!parsedRequest.success) {
      sendApiError(
        response,
        400,
        'invalid_request',
        'The staff login request is invalid.',
        validationDetails(parsedRequest.error.issues),
      )
      return
    }

    const ipAddress = clientIp(request.ip)
    const rateLimitKey = loginRateLimitKey(
      ipAddress,
      parsedRequest.data.email,
    )
    const rateLimit = checkLoginRateLimit(rateLimitKey)

    if (!rateLimit.allowed) {
      response.setHeader(
        'Retry-After',
        String(rateLimit.retryAfterSeconds),
      )
      sendApiError(
        response,
        429,
        'too_many_login_attempts',
        'Too many failed sign-in attempts. Try again later.',
      )
      return
    }

    try {
      const result = await loginStaff({
        email: parsedRequest.data.email,
        password: parsedRequest.data.password,
        ipAddress,
      })

      clearLoginRateLimit(rateLimitKey)
      setStaffSessionCookie(
        response,
        result.token,
        new Date(result.expiresAt),
      )

      response.json(
        staffSessionResponseSchema.parse({
          user: result.user,
          permissions: result.permissions,
          expiresAt: result.expiresAt,
        }),
      )
    } catch (error) {
      if (
        error instanceof StaffError &&
        error.code === 'invalid_credentials'
      ) {
        recordFailedLogin(rateLimitKey)
      }

      throw error
    }
  } catch (error) {
    if (error instanceof StaffError) {
      sendApiError(response, error.statusCode, error.code, error.message)
      return
    }

    next(error)
  }
})

staffAuthRouter.get(
  '/me',
  requireStaffSession,
  async (request, response, next) => {
    try {
      const actor = request.staff

      if (!actor) {
        sendApiError(
          response,
          401,
          'authentication_required',
          'Sign in with a staff account to continue.',
        )
        return
      }

      const user = await findStaffUserById(actor.user.id)

      if (!user || !user.active) {
        clearStaffSessionCookie(response)
        sendApiError(
          response,
          401,
          'authentication_required',
          'Your staff session is invalid or has expired.',
        )
        return
      }

      response.json(
        staffSessionResponseSchema.parse({
          user: toStaffUser(user),
          permissions: actor.permissions,
          expiresAt: actor.expiresAt.toISOString(),
        }),
      )
    } catch (error) {
      next(error)
    }
  },
)

staffAuthRouter.post('/logout', async (request, response, next) => {
  try {
    await logoutStaff({
      token: readSessionToken(request.headers.cookie),
      ipAddress: clientIp(request.ip),
    })
    clearStaffSessionCookie(response)
    response.status(204).end()
  } catch (error) {
    next(error)
  }
})
