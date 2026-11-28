import type {
  CashPaymentProvider,
  PaymentProvider,
  SimulatedPaymentProvider,
} from './payment-provider.js'
import { createCashPaymentProvider } from './cash-payment-provider.js'
import { createSimulatedPaymentProvider } from './simulated-payment-provider.js'

const simulatedPaymentProvider = createSimulatedPaymentProvider()
const cashPaymentProvider = createCashPaymentProvider()

export function getPaymentProvider(): PaymentProvider {
  return simulatedPaymentProvider
}

export function getSimulatedPaymentProvider(): SimulatedPaymentProvider {
  return simulatedPaymentProvider
}

export function getCashPaymentProvider(): CashPaymentProvider {
  return cashPaymentProvider
}
