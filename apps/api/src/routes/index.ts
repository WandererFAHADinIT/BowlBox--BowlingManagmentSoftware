import { Router } from 'express'

import { availabilityRouter } from './availability.js'
import { bookingsRouter } from './bookings.js'
import { healthRouter } from './health.js'
import { paymentsRouter } from './payments.js'
import { staffRouter } from './staff.js'
import { venueRouter } from './venue.js'
import { walkInPaymentsRouter } from './walk-in-payments.js'

export const apiRouter = Router()

apiRouter.use('/health', healthRouter)
apiRouter.use('/venue', venueRouter)
apiRouter.use('/availability', availabilityRouter)
apiRouter.use('/bookings', bookingsRouter)
apiRouter.use('/payments', paymentsRouter)
apiRouter.use('/walk-in-payments', walkInPaymentsRouter)
apiRouter.use('/staff', staffRouter)
