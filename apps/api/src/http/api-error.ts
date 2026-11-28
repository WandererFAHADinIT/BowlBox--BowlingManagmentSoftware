import type { Response } from 'express'
import type { ApiErrorDetails, ApiErrorResponse } from '@bowlbox/shared'

export function sendApiError(
  response: Response,
  status: number,
  code: string,
  message: string,
  details?: ApiErrorDetails,
): void {
  const body: ApiErrorResponse = {
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  }

  response.status(status).json(body)
}

export function validationDetails(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): ApiErrorDetails {
  const details: ApiErrorDetails = {}

  for (const issue of issues) {
    const field = issue.path.length > 0 ? issue.path.map(String).join('.') : '_root'
    details[field] = [...(details[field] ?? []), issue.message]
  }

  return details
}
