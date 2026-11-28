import type {
  CompleteSimulatedPaymentInput,
  InitiatePaymentInput,
  ProviderPaymentResult,
  SimulatedPaymentProvider,
} from './payment-provider.js'

const OUTCOME_STATUS = {
  succeed: 'succeeded',
  fail: 'failed',
  cancel: 'cancelled',
} as const

const OUTCOME_FAILURE_REASON = {
  succeed: null,
  fail: 'simulated_failure',
  cancel: 'simulated_cancellation',
} as const

function providerResult(
  input: InitiatePaymentInput,
  status: ProviderPaymentResult['status'],
  failureReason: string | null,
): ProviderPaymentResult {
  return {
    providerReference: input.providerReference,
    status,
    amountMinor: input.amountMinor,
    currency: input.currency,
    failureReason,
    processedAt: new Date(),
  }
}

export function createSimulatedPaymentProvider(): SimulatedPaymentProvider {
  return {
    name: 'simulated',

    createReference(paymentId) {
      return `sim_${paymentId}`
    },

    async initiatePayment(input) {
      return providerResult(input, 'pending', null)
    },

    async completePayment(input: CompleteSimulatedPaymentInput) {
      return providerResult(
        input,
        OUTCOME_STATUS[input.outcome],
        OUTCOME_FAILURE_REASON[input.outcome],
      )
    },
  }
}
