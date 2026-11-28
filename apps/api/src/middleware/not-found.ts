import type { RequestHandler } from 'express'
import type { ApiErrorResponse } from '@bowlbox/shared'

export const notFoundHandler: RequestHandler = (_request, response) => {
  const body: ApiErrorResponse = {
    error: {
      code: 'not_found',
      message: 'The requested API route does not exist.',
    },
  }

  response.status(404).json(body)
}
