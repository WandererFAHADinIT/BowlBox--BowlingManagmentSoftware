import { Router, type Response } from 'express'
import { simulatePaymentRequestSchema } from '@bowlbox/shared'

import {
  loadActiveStaffSession,
  readSessionToken,
} from '../auth/session.js'
import { sendApiError, validationDetails } from '../http/api-error.js'
import { sendPaymentFlowError } from '../http/payment-error.js'
import {
  toPaymentCompletionResponse,
  toPaymentDetails,
} from '../http/payment-response.js'
import {
  completeSimulatedPayment,
  getPaymentById,
} from '../services/payments.js'

export const paymentsRouter = Router()

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function validPaymentIdOrError(
  paymentId: string,
  response: Response,
): boolean {
  if (UUID_PATTERN.test(paymentId)) {
    return true
  }

  sendApiError(
    response,
    400,
    'invalid_payment_id',
    'The payment id must be a UUID.',
  )
  return false
}

paymentsRouter.get('/:id', async (request, response, next) => {
  try {
    const paymentId = request.params.id

    if (!validPaymentIdOrError(paymentId, response)) {
      return
    }

    const payment = await getPaymentById(paymentId)

    if (payment.booking.source === 'walk_in') {
      const token = readSessionToken(request.headers.cookie)
      const session = token ? await loadActiveStaffSession(token) : null

      if (!session || session.user.venueId !== payment.booking.venueId) {
        sendApiError(
          response,
          404,
          'payment_not_found',
          'The payment does not exist.',
        )
        return
      }
    }

    response.json(toPaymentDetails(payment))
  } catch (error) {
    if (sendPaymentFlowError(response, error)) {
      return
    }

    next(error)
  }
})

paymentsRouter.post('/:id/simulate', async (request, response, next) => {
  try {
    const paymentId = request.params.id

    if (!validPaymentIdOrError(paymentId, response)) {
      return
    }

    const parsedRequest = simulatePaymentRequestSchema.safeParse(request.body)

    if (!parsedRequest.success) {
      sendApiError(
        response,
        400,
        'invalid_request',
        'The simulated payment request is invalid.',
        validationDetails(parsedRequest.error.issues),
      )
      return
    }

    const payment = await completeSimulatedPayment(
      paymentId,
      parsedRequest.data.outcome,
    )

    response.json(toPaymentCompletionResponse(payment))
  } catch (error) {
    if (sendPaymentFlowError(response, error)) {
      return
    }

    next(error)
  }
})
