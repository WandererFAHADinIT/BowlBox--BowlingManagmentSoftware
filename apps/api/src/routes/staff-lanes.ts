import { Router, type Request, type Response } from 'express'
import {
  createLaneBlockRequestSchema,
  staffLaneBlockSchema,
  staffLaneListResponseSchema,
  staffLaneSchema,
  updateLaneStatusRequestSchema,
} from '@bowlbox/shared'

import { requirePermission } from '../auth/middleware.js'
import type { AuthenticatedStaff } from '../auth/types.js'
import { sendApiError, validationDetails } from '../http/api-error.js'
import {
  createLaneBlock,
  endLaneBlock,
  LaneError,
  listStaffLanes,
  updateLaneStatus,
} from '../services/lanes.js'

export const staffLanesRouter = Router()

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

function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
}

staffLanesRouter.get(
  '/',
  requirePermission('lanes.view'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const lanes = await listStaffLanes(actor.user.venueId)

      response.json(
        staffLaneListResponseSchema.parse({
          lanes,
        }),
      )
    } catch (error) {
      next(error)
    }
  },
)

staffLanesRouter.post(
  '/:laneId/blocks',
  requirePermission('lanes.manage'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const laneId = routeParam(request.params.laneId)

      if (!laneId) {
        sendApiError(
          response,
          400,
          'invalid_lane_id',
          'The lane id is required.',
        )
        return
      }

      const parsedRequest = createLaneBlockRequestSchema.safeParse(
        request.body,
      )

      if (!parsedRequest.success) {
        sendApiError(
          response,
          400,
          'invalid_request',
          'The lane block request is invalid.',
          validationDetails(parsedRequest.error.issues),
        )
        return
      }

      const block = await createLaneBlock({
        venueId: actor.user.venueId,
        laneId,
        actor,
        request: parsedRequest.data,
        ipAddress: request.ip,
      })

      response.status(201).json(staffLaneBlockSchema.parse(block))
    } catch (error) {
      if (error instanceof LaneError) {
        sendApiError(response, error.statusCode, error.code, error.message)
        return
      }

      next(error)
    }
  },
)

staffLanesRouter.post(
  '/:laneId/blocks/:blockId/end',
  requirePermission('lanes.manage'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const laneId = routeParam(request.params.laneId)
      const blockId = routeParam(request.params.blockId)

      if (!laneId) {
        sendApiError(
          response,
          400,
          'invalid_lane_id',
          'The lane id is required.',
        )
        return
      }

      if (!UUID_PATTERN.test(blockId)) {
        sendApiError(
          response,
          400,
          'invalid_lane_block_id',
          'The lane block id must be a UUID.',
        )
        return
      }

      const block = await endLaneBlock({
        venueId: actor.user.venueId,
        laneId,
        blockId,
        actor,
        ipAddress: request.ip,
      })

      response.json(staffLaneBlockSchema.parse(block))
    } catch (error) {
      if (error instanceof LaneError) {
        sendApiError(response, error.statusCode, error.code, error.message)
        return
      }

      next(error)
    }
  },
)

staffLanesRouter.patch(
  '/:laneId/status',
  requirePermission('lanes.manage'),
  async (request, response, next) => {
    try {
      const actor = actorOrError(request, response)

      if (!actor) {
        return
      }

      const laneId = routeParam(request.params.laneId)

      if (!laneId) {
        sendApiError(
          response,
          400,
          'invalid_lane_id',
          'The lane id is required.',
        )
        return
      }

      const parsedRequest = updateLaneStatusRequestSchema.safeParse(
        request.body,
      )

      if (!parsedRequest.success) {
        sendApiError(
          response,
          400,
          'invalid_request',
          'The lane status request is invalid.',
          validationDetails(parsedRequest.error.issues),
        )
        return
      }

      const lane = await updateLaneStatus({
        venueId: actor.user.venueId,
        laneId,
        status: parsedRequest.data.status,
        actor,
        ipAddress: request.ip,
      })

      response.json(staffLaneSchema.parse(lane))
    } catch (error) {
      if (error instanceof LaneError) {
        sendApiError(response, error.statusCode, error.code, error.message)
        return
      }

      next(error)
    }
  },
)
