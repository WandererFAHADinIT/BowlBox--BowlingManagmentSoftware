import type { Response } from 'express'

import { PaymentFlowError } from '../services/payments.js'
import { sendApiError } from './api-error.js'

export function sendPaymentFlowError(
  response: Response,
  error: unknown,
): boolean {
  if (!(error instanceof PaymentFlowError)) {
    return false
  }

  sendApiError(
    response,
    error.statusCode,
    error.code,
    error.message,
  )
  return true
}
