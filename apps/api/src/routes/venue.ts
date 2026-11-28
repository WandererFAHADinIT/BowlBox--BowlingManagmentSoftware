import { Router } from 'express'
import type { ApiErrorResponse } from '@bowlbox/shared'

import { findDemoVenue, toVenueSettings } from '../services/venue.js'

export const venueRouter = Router()

venueRouter.get('/', async (_request, response, next) => {
  try {
    const venue = await findDemoVenue()

    if (!venue) {
      const body: ApiErrorResponse = {
        error: {
          code: 'venue_not_found',
          message: 'The demo venue has not been seeded.',
        },
      }

      response.status(404).json(body)
      return
    }

    response.json(toVenueSettings(venue))
  } catch (error) {
    next(error)
  }
})
