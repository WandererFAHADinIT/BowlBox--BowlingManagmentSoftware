import type { SimulatedPaymentOutcome } from '@bowlbox/shared'

export type ProviderPaymentStatus =
  | 'pending'
  | 'succeeded'
  | 'failed'
  | 'cancelled'

export interface ProviderPaymentResult {
  providerReference: string
  status: ProviderPaymentStatus
  amountMinor: number
  currency: string
  failureReason: string | null
  processedAt: Date
}

export interface InitiatePaymentInput {
  providerReference: string
  amountMinor: number
  currency: string
}

export interface CompleteSimulatedPaymentInput
  extends InitiatePaymentInput {
  outcome: SimulatedPaymentOutcome
}

export interface PaymentProvider {
  readonly name: string
  createReference(paymentId: string): string
  initiatePayment(input: InitiatePaymentInput): Promise<ProviderPaymentResult>
}

export interface SimulatedPaymentProvider extends PaymentProvider {
  completePayment(
    input: CompleteSimulatedPaymentInput,
  ): Promise<ProviderPaymentResult>
}

export interface CashPaymentProvider {
  readonly name: string
  createReference(paymentId: string): string
  collectPayment(input: InitiatePaymentInput): Promise<ProviderPaymentResult>
}
