import { Router } from 'express'

import { requireStaffSession } from '../auth/middleware.js'
import { requireTrustedOrigin } from '../auth/origin.js'
import { staffAuditRouter } from './staff-audit.js'
import { staffAuthRouter } from './staff-auth.js'
import { staffBookingsRouter } from './staff-bookings.js'
import { staffDashboardRouter } from './staff-dashboard.js'
import { staffLanesRouter } from './staff-lanes.js'
import { staffReportsRouter } from './staff-reports.js'
import { staffUsersRouter } from './staff-users.js'

export const staffRouter = Router()

staffRouter.use(requireTrustedOrigin)
staffRouter.use('/auth', staffAuthRouter)
staffRouter.use('/dashboard', requireStaffSession, staffDashboardRouter)
staffRouter.use('/reports', requireStaffSession, staffReportsRouter)
staffRouter.use('/users', requireStaffSession, staffUsersRouter)
staffRouter.use('/audit', requireStaffSession, staffAuditRouter)
staffRouter.use('/bookings', requireStaffSession, staffBookingsRouter)
staffRouter.use('/lanes', requireStaffSession, staffLanesRouter)
