import {
  useEffect,
  useState,
  type ReactNode,
} from 'react'
import {
  Link,
  useParams,
} from 'react-router-dom'
import type {
  CheckoutResponse,
  PaymentCompletionResponse,
  SimulatedPaymentOutcome,
  WalkInOnlinePayment,
} from '@bowlbox/shared'

import {
  ApiClientError,
  completeWalkInSimulatedPayment,
  fetchWalkInPayment,
  getApiErrorMessage,
  initiateWalkInCheckout,
} from '../api/client.ts'
import { formatIsoLongDate } from '../booking/dateUtils.ts'
import {
  formatCurrency,
  formatIsoTimeRange,
} from '../booking/format.ts'

import { BrandMark, Wordmark } from '../ui/BrandMark.tsx'

import '../booking/booking.css'

/** Same header, canvas and footer as the booking flow, for payment links. */
function PaymentShell({ children }: { children: ReactNode }) {
  return (
    <div className="booking-page booking-page--payment">
      <header className="site-header">
        <div className="site-header__inner">
          <Link className="brand" to="/" aria-label="BowlBox Home">
            <BrandMark />
            <span className="brand-copy">
              <Wordmark />
              <small>Walk-in payment</small>
            </span>
          </Link>
          <span className="site-header__badge">
            <span className="site-header__lock" aria-hidden="true" />
            Secure payment link
          </span>
        </div>
      </header>
      {children}
      <footer className="site-footer">
        <div className="site-footer__inner">
          <Link className="site-footer__brand" to="/" aria-label="BowlBox home">
            <BrandMark size={26} />
            <Wordmark />
          </Link>
          <p>Questions about this payment? Ask the BowlBox front desk.</p>
        </div>
      </footer>
    </div>
  )
}

type PaymentAction = 'checkout' | SimulatedPaymentOutcome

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

export function WalkInPaymentPage() {
  const { token = '' } = useParams()
  const [booking, setBooking] = useState<WalkInOnlinePayment | null>(null)
  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null)
  const [completion, setCompletion] =
    useState<PaymentCompletionResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [action, setAction] = useState<PaymentAction | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    setLoading(true)
    setError(null)

    fetchWalkInPayment(token, controller.signal)
      .then((response) => {
        if (active) {
          setBooking(response)
          setCheckout(null)
          setCompletion(null)
        }
      })
      .catch((caught: unknown) => {
        if (active && !controller.signal.aborted) {
          setError(getApiErrorMessage(caught))
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false)
        }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [reloadKey, token])

  const payment =
    completion?.payment ??
    checkout?.payment ??
    booking?.payment ??
    null
  const isPaid =
    payment?.status === 'succeeded' ||
    booking?.paymentState === 'paid'
  const isPending = payment?.status === 'pending'
  const isStopped =
    payment?.status === 'failed' ||
    payment?.status === 'cancelled'
  const isBusy = action !== null

  function refresh() {
    setReloadKey((current) => current + 1)
  }

  async function handleCheckout() {
    if (isBusy) {
      return
    }

    setAction('checkout')
    setActionError(null)

    try {
      const response = await initiateWalkInCheckout(token)
      setCheckout(response)
      setCompletion(null)
    } catch (caught) {
      if (
        caught instanceof ApiClientError &&
        caught.code === 'booking_already_paid'
      ) {
        refresh()
      } else {
        setActionError(getApiErrorMessage(caught))
      }
    } finally {
      setAction(null)
    }
  }

  async function handleSimulate(outcome: SimulatedPaymentOutcome) {
    if (isBusy || !payment) {
      return
    }

    setAction(outcome)
    setActionError(null)

    try {
      const response = await completeWalkInSimulatedPayment(
        token,
        payment.paymentId,
        outcome,
      )

      setCompletion(response)
      setBooking((current) =>
        current
          ? {
              ...current,
              payment: response.payment,
              paymentState:
                response.payment.status === 'succeeded'
                  ? 'paid'
                  : current.paymentState,
            }
          : current,
      )
    } catch (caught) {
      setActionError(getApiErrorMessage(caught))
    } finally {
      setAction(null)
    }
  }

  if (loading) {
    return (
      <PaymentShell>
        <main className="confirmation">
          <section className="confirmation-card is-loading" aria-live="polite">
            <p className="eyebrow">Walk-in payment</p>
            <h1>Loading your payment link...</h1>
            <span className="bb-spinner" aria-hidden="true" />
          </section>
        </main>
      </PaymentShell>
    )
  }

  if (error || !booking) {
    return (
      <PaymentShell>
        <main className="confirmation">
          <section className="confirmation-card is-error" aria-live="polite">
            <p className="eyebrow">Walk-in payment</p>
            <h1>Payment link unavailable</h1>
            <p className="confirmation-lede">
              {error ??
                'This payment link is invalid or has expired. Ask the venue desk for a new link.'}
            </p>
            <Link className="button button--secondary" to="/book">
              Back to booking
            </Link>
          </section>
        </main>
      </PaymentShell>
    )
  }

  const totalMinor =
    payment?.amountMinor ?? booking.priceBreakdown.totalMinor
  const currency = payment?.currency ?? booking.priceBreakdown.currency

  return (
    <PaymentShell>
      <main className="confirmation checkout">
        <section
          className="confirmation-card checkout-card"
          aria-labelledby="walk-in-payment-heading"
        >
          <p className="eyebrow">Walk-in payment</p>
          <h1 id="walk-in-payment-heading">
            {isPaid
              ? `Payment received, ${booking.customer.firstName}.`
              : `Complete payment, ${booking.customer.firstName}.`}
          </h1>
          <p className="confirmation-lede">
            Your lane at {booking.venueName} is already confirmed. Payment is
            recorded separately from the booking status.
          </p>

          <dl className="confirmation-details">
            <div>
              <dt>Date</dt>
              <dd>
                {formatIsoLongDate(booking.startTime, booking.timezone)}
              </dd>
            </div>
            <div>
              <dt>Time</dt>
              <dd>
                {formatIsoTimeRange(
                  booking.startTime,
                  booking.endTime,
                  booking.timezone,
                )}
              </dd>
            </div>
            <div>
              <dt>Lane</dt>
              <dd>{booking.lane.name}</dd>
            </div>
            <div>
              <dt>Bowlers</dt>
              <dd>{booking.partySize}</dd>
            </div>
          </dl>

          <div className="summary-prices checkout-prices">
            <div className="summary-total">
              <span>{isPaid ? 'Total paid' : 'Amount due'}</span>
              <strong>{formatCurrency(totalMinor, currency)}</strong>
            </div>
          </div>

          {isPaid ? (
            <div className="payment-success" role="status">
              <strong>Payment received</strong>
              <p>
                {payment?.paidAt
                  ? `Paid ${new Date(payment.paidAt).toLocaleString()}.`
                  : 'Your payment has been recorded.'}
              </p>
            </div>
          ) : (
            <>
              <div className="payment-heading">
                <div>
                  <p className="eyebrow">Simulated checkout</p>
                  <h2>Payment</h2>
                </div>
                {payment ? (
                  <span
                    className={`payment-status payment-status--${payment.status}`}
                  >
                    {paymentStatusLabel(payment.status)}
                  </span>
                ) : (
                  <span className="payment-status">Unpaid</span>
                )}
              </div>

              {actionError ? (
                <p className="field-error" role="alert">
                  {actionError}
                </p>
              ) : null}

              {payment?.status === 'failed' ? (
                <div
                  className="checkout-alert checkout-alert--warning"
                  role="alert"
                >
                  <strong>Payment failed.</strong>
                  <p>Your booking is still confirmed. You can try again.</p>
                </div>
              ) : null}

              {payment?.status === 'cancelled' ? (
                <div
                  className="checkout-alert checkout-alert--warning"
                  role="alert"
                >
                  <strong>Payment cancelled.</strong>
                  <p>Your booking is still confirmed. You can try again.</p>
                </div>
              ) : null}

              {isPending ? (
                <div className="checkout-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void handleSimulate('succeed')
                    }}
                  >
                    {action === 'succeed'
                      ? 'Processing payment...'
                      : 'Complete demo payment'}
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void handleSimulate('fail')
                    }}
                  >
                    Simulate failed payment
                  </button>
                  <button
                    className="button button--secondary"
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void handleSimulate('cancel')
                    }}
                  >
                    Cancel payment
                  </button>
                </div>
              ) : (
                <div className="checkout-actions">
                  <button
                    className="button button--primary"
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      void handleCheckout()
                    }}
                  >
                    {action === 'checkout'
                      ? 'Starting payment...'
                      : isStopped
                        ? 'Try payment again'
                        : 'Continue to payment'}
                  </button>
                </div>
              )}

              <p className="summary-note">
                Payment is simulated for this demo. A successful online payment
                does not change the booking status.
              </p>
            </>
          )}
        </section>
      </main>
    </PaymentShell>
  )
}
