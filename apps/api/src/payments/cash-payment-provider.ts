import type {
  CashPaymentProvider,
  InitiatePaymentInput,
  ProviderPaymentResult,
} from './payment-provider.js'

function providerResult(
  input: InitiatePaymentInput,
): ProviderPaymentResult {
  return {
    providerReference: input.providerReference,
    status: 'succeeded',
    amountMinor: input.amountMinor,
    currency: input.currency,
    failureReason: null,
    processedAt: new Date(),
  }
}

export function createCashPaymentProvider(): CashPaymentProvider {
  return {
    name: 'cash',

    createReference(paymentId) {
      return `cash_${paymentId}`
    },

    async collectPayment(input) {
      return providerResult(input)
    },
  }
}
