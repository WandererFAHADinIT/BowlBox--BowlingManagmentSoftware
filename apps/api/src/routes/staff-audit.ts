import { Router } from 'express'
import {
  auditEventListResponseSchema,
  auditEventQuerySchema,
} from '@bowlbox/shared'

import { listPaginatedAuditEvents } from '../audit/audit-events.js'
import { requirePermission } from '../auth/middleware.js'
import { sendApiError, validationDetails } from '../http/api-error.js'

export const staffAuditRouter = Router()

staffAuditRouter.get(
  '/',
  requirePermission('audit.view'),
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

      const parsedQuery = auditEventQuerySchema.safeParse(request.query)

      if (!parsedQuery.success) {
        sendApiError(
          response,
          400,
          'invalid_request',
          'Invalid audit query parameters.',
          validationDetails(parsedQuery.error.issues),
        )
        return
      }

      const query = parsedQuery.data

      if (query.startDate && query.endDate && query.startDate > query.endDate) {
        sendApiError(
          response,
          400,
          'invalid_date_range',
          'The start date cannot be after the end date.',
        )
        return
      }

      const result = await listPaginatedAuditEvents({
        venueId: actor.user.venueId,
        page: query.page,
        limit: query.limit,
        startDate: query.startDate,
        endDate: query.endDate,
        action: query.action,
        entityType: query.entityType,
        actorStaffId: query.actorStaffId,
      })

      response.json(auditEventListResponseSchema.parse(result))
    } catch (error) {
      next(error)
    }
  },
)
