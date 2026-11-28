import { Router } from 'express'
import { staffDashboardOverviewSchema } from '@bowlbox/shared'

import { requirePermission } from '../auth/middleware.js'
import { sendApiError } from '../http/api-error.js'
import {
  DashboardError,
  getStaffDashboardOverview,
} from '../services/dashboard.js'

export const staffDashboardRouter = Router()

staffDashboardRouter.get(
  '/',
  requirePermission('bookings.view'),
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

      const overview = await getStaffDashboardOverview(
        actor.user.venueId,
        actor,
      )

      response.json(staffDashboardOverviewSchema.parse(overview))
    } catch (error) {
      if (error instanceof DashboardError) {
        sendApiError(response, error.statusCode, error.code, error.message)
        return
      }

      next(error)
    }
  },
)
