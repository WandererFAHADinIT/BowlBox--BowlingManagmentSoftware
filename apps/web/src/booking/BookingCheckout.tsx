import { useEffect, useMemo, useState } from 'react'

import type {
  BookingHoldResponse,
  CheckoutResponse,
  GuestCustomer,
  Lane,
  PaymentCompletionResponse,
  ShoeSelection,
  SimulatedPaymentOutcome,
  VenueSettings,
} from '@bowlbox/shared'

import { formatIsoLongDate } from './dateUtils.ts'
import { formatCurrency, formatIsoTimeRange } from './format.ts'

interface BookingCheckoutProps {
  venue: VenueSettings
  hold: BookingHoldResponse
  lane: Lane
  customer: GuestCustomer
  partySize: number
  shoeSelections: ShoeSelection[]
  checkout: CheckoutResponse | null
  paymentResult: PaymentCompletionResponse | null
  isCheckingOut: boolean
  isCompletingPayment: SimulatedPaymentOutcome | null
  checkoutError: string | null
  paymentError: string | null
  holdExpiredByServer: boolean
  isConfirmingBooking: boolean
  confirmationError: string | null
  onCheckout: () => void
  onSimulatePayment: (outcome: SimulatedPaymentOutcome) => void
  onRetryConfirmation: () => void
  onReturnToAvailability: () => void
}

function formatShoeSelections(shoeSelections: ShoeSelection[]): string {
  if (shoeSelections.length === 0) {
    return 'No shoe rental'
  }

  return shoeSelections
    .map((selection) => `${selection.quantity} × Size ${selection.size}`)
    .join(', ')
}

function formatCountdown(remainingMs: number): string {
  const totalSeconds = Math.ceil(remainingMs / 1000)
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60

  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}

function paymentStatusLabel(status: string): string {
  switch (status) {
    case 'pending':
      return 'Awaiting payment'
    case 'succeeded':
      return 'Payment succeeded'
    case 'failed':
      return 'Payment failed'
    case 'cancelled':
      return 'Payment cancelled'
    default:
      return status
  }
}

export function BookingCheckout({
  venue,
  hold,
  lane,
  customer,
  partySize,
  shoeSelections,
  checkout,
  paymentResult,
  isCheckingOut,
  isCompletingPayment,
  checkoutError,
  paymentError,
  holdExpiredByServer,
  isConfirmingBooking,
  confirmationError,
  onCheckout,
  onSimulatePayment,
  onRetryConfirmation,
  onReturnToAvailability,
}: BookingCheckoutProps) {
  const [now, setNow] = useState(() => Date.now())
  const expiresAt = new Date(hold.expiresAt).getTime()
  const remainingMs = Math.max(0, expiresAt - now)
  const expired = remainingMs <= 0
  const holdExpired = expired || holdExpiredByServer
  const activePayment = paymentResult?.payment ?? checkout?.payment ?? null
  const isPaymentPending = activePayment?.status === 'pending'
  const isPaymentSucceeded = activePayment?.status === 'succeeded'
  const isPaymentStopped =
    activePayment?.status === 'failed' || activePayment?.status === 'cancelled'
  const isPaymentBusy = isCompletingPayment !== null
  const price = hold.priceBreakdown

  const priceItems = useMemo(() => price.lineItems, [price.lineItems])

  useEffect(() => {
    if (expired) {
      return
    }

    const timer = window.setInterval(() => {
      setNow(Date.now())
    }, 1000)

    return () => {
      window.clearInterval(timer)
    }
  }, [expired, expiresAt])

  return (
    <main className="confirmation checkout">
      <section className="confirmation-card checkout-card" aria-labelledby="checkout-heading">
        <p className="eyebrow">Lane held</p>
        <h1 id="checkout-heading">
          {checkout ? 'Complete your payment' : 'Review your booking'}
        </h1>
        <p className="confirmation-lede">
          {venue.name} is holding {lane.name} for you. Complete the demo payment
          before the hold expires.
        </p>

        <div
          className={`hold-timer${holdExpired ? ' is-expired' : ''}`}
          role="status"
          aria-live="polite"
        >
          <div className="hold-timer__label">
            <span className="hold-timer__pulse" aria-hidden="true" />
            <span>{holdExpired ? 'Hold expired' : 'Hold expires in'}</span>
          </div>
          <strong className="hold-timer__digits">{formatCountdown(remainingMs)}</strong>
        </div>

        <dl className="confirmation-details">
          <div>
            <dt>Date</dt>
            <dd>{formatIsoLongDate(hold.startTime, venue.timezone)}</dd>
          </div>
          <div>
            <dt>Time</dt>
            <dd>{formatIsoTimeRange(hold.startTime, hold.endTime, venue.timezone)}</dd>
          </div>
          <div>
            <dt>Lane</dt>
            <dd>{lane.name}</dd>
          </div>
          <div>
            <dt>Bowlers</dt>
            <dd>
              {partySize} {partySize === 1 ? 'bowler' : 'bowlers'}
            </dd>
          </div>
          <div>
            <dt>Shoe rental</dt>
            <dd>{formatShoeSelections(shoeSelections)}</dd>
          </div>
          <div>
            <dt>Booked for</dt>
            <dd>
              {customer.firstName} {customer.lastName}
            </dd>
          </div>
        </dl>

        <div className="summary-prices checkout-prices">
          {priceItems.map((item, index) => (
            <div key={`${item.label}-${index}`}>
              <span>
                {item.label}
                {item.quantity ? ` × ${item.quantity}` : ''}
              </span>
              <strong>{formatCurrency(item.amountMinor, price.currency)}</strong>
            </div>
          ))}
          <div className="summary-total">
            <span>Total</span>
            <strong>{formatCurrency(price.totalMinor, price.currency)}</strong>
          </div>
        </div>

        {holdExpired ? (
          <div className="checkout-alert" role="alert">
            <strong>This hold has expired.</strong>
            <p>Your lane has been released. Return to availability to choose another session.</p>
            <div className="checkout-actions">
              <button
                className="button button--secondary"
                type="button"
                onClick={onReturnToAvailability}
              >
                Return to availability
              </button>
            </div>
          </div>
        ) : checkout ? (
          isPaymentSucceeded ? (
            <div className="payment-success" role="status">
              <strong>Payment received</strong>
              <p>
                {isConfirmingBooking
                  ? 'Loading your confirmed booking…'
                  : confirmationError ?? 'Preparing your confirmation…'}
              </p>
              {confirmationError ? (
                <button
                  className="button button--secondary"
                  type="button"
                  onClick={onRetryConfirmation}
                >
                  Retry confirmation
                </button>
              ) : null}
            </div>
          ) : (
            <>
              <div className="payment-heading">
                <div>
                  <p className="eyebrow">Simulated checkout</p>
                  <h2>Payment</h2>
                </div>
                {activePayment ? (
                  <span className={`payment-status payment-status--${activePayment.status}`}>
                    {paymentStatusLabel(activePayment.status)}
                  </span>
                ) : null}
              </div>

              {activePayment ? (
                <p className="payment-amount">
                  Amount due{' '}
                  <strong>
                    {formatCurrency(activePayment.amountMinor, activePayment.currency)}
                  </strong>
                </p>
              ) : null}

              {paymentError ? (
                <p className="field-error" role="alert">
                  {paymentError}
                </p>
              ) : null}

              {activePayment?.status === 'failed' ? (
                <div className="checkout-alert checkout-alert--warning" role="alert">
                  <strong>Payment failed.</strong>
                  <p>Your lane is still held until the timer runs out. You can try again.</p>
                </div>
              ) : null}

              {activePayment?.status === 'cancelled' ? (
                <div className="checkout-alert checkout-alert--warning" role="alert">
                  <strong>Payment cancelled.</strong>
                  <p>Your lane is still held until the timer runs out. You can try again.</p>
                </div>
              ) : null}

              {isPaymentPending ? (
                <div className="checkout-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    disabled={isPaymentBusy}
                    onClick={() => onSimulatePayment('succeed')}
                  >
                    {isCompletingPayment === 'succeed'
                      ? 'Processing payment…'
                      : 'Complete demo payment'}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={isPaymentBusy}
                    onClick={() => onSimulatePayment('fail')}
                  >
                    Simulate failed payment
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={isPaymentBusy}
                    onClick={() => onSimulatePayment('cancel')}
                  >
                    Cancel payment
                  </button>
                </div>
              ) : null}

              {isPaymentStopped ? (
                <div className="checkout-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    disabled={isCheckingOut}
                    onClick={onCheckout}
                  >
                    {isCheckingOut ? 'Starting payment…' : 'Try payment again'}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={onReturnToAvailability}
                  >
                    Return to availability
                  </button>
                </div>
              ) : null}
            </>
          )
        ) : (
          <>
            {checkoutError ? (
              <div className="checkout-alert" role="alert">
                <strong>Checkout could not start.</strong>
                <p>{checkoutError}</p>
                <div className="checkout-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    disabled={isCheckingOut}
                    onClick={onCheckout}
                  >
                    {isCheckingOut ? 'Starting payment…' : 'Try checkout again'}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    onClick={onReturnToAvailability}
                  >
                    Return to availability
                  </button>
                </div>
              </div>
            ) : null}

            <button
              className="button button--primary button--wide"
              type="button"
              disabled={isCheckingOut || Boolean(checkoutError)}
              onClick={onCheckout}
            >
              {isCheckingOut ? 'Starting secure checkout…' : 'Continue to payment'}
            </button>
            <p className="summary-note">
              Payment is simulated for this demo. Your booking is only confirmed after
              the payment succeeds.
            </p>
          </>
        )}
      </section>
    </main>
  )
}
