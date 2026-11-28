import { Router, type Response } from 'express'
import { simulatePaymentRequestSchema } from '@bowlbox/shared'

import { sendApiError, validationDetails } from '../http/api-error.js'
import { sendPaymentFlowError } from '../http/payment-error.js'
import {
  toCheckoutResponse,
  toPaymentCompletionResponse,
} from '../http/payment-response.js'
import { walkInTokenRateLimitMiddleware } from '../payments/rate-limit.js'
import {
  completeWalkInPaymentByToken,
  getWalkInPaymentByToken,
  initiateWalkInPaymentByToken,
} from '../services/walk-in-payments.js'

export const walkInPaymentsRouter = Router()

walkInPaymentsRouter.use((_request, response, next) => {
  response.setHeader(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, private',
  )
  response.setHeader('Pragma', 'no-cache')
  response.setHeader('Referrer-Policy', 'no-referrer')
  next()
})

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function routeParam(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? '' : value ?? ''
}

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

walkInPaymentsRouter.get(
  '/:token',
  walkInTokenRateLimitMiddleware,
  async (request, response, next) => {
    try {
      const token = routeParam(request.params.token)
      const payment = await getWalkInPaymentByToken(token)

      response.json(payment)
    } catch (error) {
      if (sendPaymentFlowError(response, error)) {
        return
      }

      next(error)
    }
  },
)

walkInPaymentsRouter.post(
  '/:token/checkout',
  walkInTokenRateLimitMiddleware,
  async (request, response, next) => {
    try {
      const token = routeParam(request.params.token)
      const payment = await initiateWalkInPaymentByToken(
        token,
        new Date(),
        request.ip,
      )

      response.status(201).json(toCheckoutResponse(payment))
    } catch (error) {
      if (sendPaymentFlowError(response, error)) {
        return
      }

      next(error)
    }
  },
)

walkInPaymentsRouter.post(
  '/:token/payments/:paymentId/simulate',
  walkInTokenRateLimitMiddleware,
  async (request, response, next) => {
    try {
      const token = routeParam(request.params.token)
      const paymentId = routeParam(request.params.paymentId)

      if (!validPaymentIdOrError(paymentId, response)) {
        return
      }

      const parsedRequest = simulatePaymentRequestSchema.safeParse(
        request.body,
      )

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

      const payment = await completeWalkInPaymentByToken(
        token,
        paymentId,
        parsedRequest.data.outcome,
        new Date(),
        request.ip,
      )

      response.json(toPaymentCompletionResponse(payment))
    } catch (error) {
      if (sendPaymentFlowError(response, error)) {
        return
      }

      next(error)
    }
  },
)
