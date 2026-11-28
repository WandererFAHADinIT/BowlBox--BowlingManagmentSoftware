import { Router } from 'express'
import { reportsQuerySchema, staffReportsResponseSchema } from '@bowlbox/shared'

import { requirePermission } from '../auth/middleware.js'
import { sendApiError, validationDetails } from '../http/api-error.js'
import { getStaffReports, ReportsError } from '../services/reports.js'

export const staffReportsRouter = Router()

staffReportsRouter.get(
  '/',
  requirePermission('reports.view'),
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

      const parsedQuery = reportsQuerySchema.safeParse(request.query)

      if (!parsedQuery.success) {
        sendApiError(
          response,
          400,
          'invalid_request',
          'Provide valid startDate and endDate parameters in YYYY-MM-DD format.',
          validationDetails(parsedQuery.error.issues),
        )
        return
      }

      const reports = await getStaffReports(
        actor.user.venueId,
        parsedQuery.data,
      )

      response.json(staffReportsResponseSchema.parse(reports))
    } catch (error) {
      if (error instanceof ReportsError) {
        sendApiError(response, error.statusCode, error.code, error.message)
        return
      }

      next(error)
    }
  },
)
