import { Router, type Request, type Response } from 'express'
import {
  createStaffUserRequestSchema,
  staffUserListResponseSchema,
  staffUserSchema,
  updateStaffUserRequestSchema,
} from '@bowlbox/shared'

import { requirePermission } from '../auth/middleware.js'
import type { AuthenticatedStaff } from '../auth/types.js'
import { sendApiError, validationDetails } from '../http/api-error.js'
import { StaffError } from '../http/staff-error.js'
import {
  createStaffUser,
  listStaffUsers,
  updateStaffUser,
} from '../services/staff-users.js'

export const staffUsersRouter = Router()

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function actorOrError(
  request: Request,
  response: Response,
): AuthenticatedStaff | null {
  if (request.staff) {
    return request.staff
  }

  sendApiError(
    response,
    401,
    'authentication_required',
    'Sign in with a staff account to continue.',
  )
  return null
}

staffUsersRouter.get(
  '/',
  requirePermission('staff.view'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const users = await listStaffUsers(actor.user.venueId)
      response.json(
        staffUserListResponseSchema.parse({
          users,
        }),
      )
    } catch (error) {
      next(error)
    }
  },
)

staffUsersRouter.post(
  '/',
  requirePermission('staff.manage'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const parsedRequest = createStaffUserRequestSchema.safeParse(
        request.body,
      )

      if (!parsedRequest.success) {
        sendApiError(
          response,
          400,
          'invalid_request',
          'The staff account request is invalid.',
          validationDetails(parsedRequest.error.issues),
        )
        return
      }

      const user = await createStaffUser({
        venueId: actor.user.venueId,
        actor,
        request: parsedRequest.data,
        ipAddress: request.ip,
      })

      response.status(201).json(
        staffUserSchema.parse(user),
      )
    } catch (error) {
      if (error instanceof StaffError) {
        sendApiError(response, error.statusCode, error.code, error.message)
        return
      }

      next(error)
    }
  },
)

staffUsersRouter.patch(
  '/:id',
  requirePermission('staff.manage'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const rawStaffUserId = request.params.id
      const staffUserId = Array.isArray(rawStaffUserId)
        ? rawStaffUserId[0]
        : rawStaffUserId

      if (!staffUserId || !UUID_PATTERN.test(staffUserId)) {
        sendApiError(
          response,
          400,
          'invalid_staff_user_id',
          'The staff account id must be a UUID.',
        )
        return
      }

      const parsedRequest = updateStaffUserRequestSchema.safeParse(
        request.body,
      )

      if (!parsedRequest.success) {
        sendApiError(
          response,
          400,
          'invalid_request',
          'The staff account update is invalid.',
          validationDetails(parsedRequest.error.issues),
        )
        return
      }

      const user = await updateStaffUser({
        venueId: actor.user.venueId,
        actor,
        staffUserId,
        request: parsedRequest.data,
        ipAddress: request.ip,
      })

      response.json(staffUserSchema.parse(user))
    } catch (error) {
      if (error instanceof StaffError) {
        sendApiError(response, error.statusCode, error.code, error.message)
        return
      }

      next(error)
    }
  },
)
