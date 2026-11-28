import type { ErrorRequestHandler } from 'express'
import type { ApiErrorResponse } from '@bowlbox/shared'

function isBodyParseError(error: unknown): boolean {
  return (
    error instanceof SyntaxError &&
    typeof error === 'object' &&
    error !== null &&
    'type' in error &&
    error.type === 'entity.parse.failed'
  )
}

export const errorHandler: ErrorRequestHandler = (error, _request, response, next) => {
  if (response.headersSent) {
    next(error)
    return
  }

  if (isBodyParseError(error)) {
    const body: ApiErrorResponse = {
      error: {
        code: 'invalid_json',
        message: 'The request body must contain valid JSON.',
      },
    }

    response.status(400).json(body)
    return
  }

  console.error(error)

  const body: ApiErrorResponse = {
    error: {
      code: 'internal_error',
      message: 'An unexpected error occurred.',
    },
  }

  response.status(500).json(body)
}
