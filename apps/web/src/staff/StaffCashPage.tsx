import {
  useCallback,
  useEffect,
  useState,
} from 'react'
import { Link } from 'react-router-dom'
import type { StaffWalkInBooking } from '@bowlbox/shared'

import {
  cancelPendingWalkInPayment,
  collectCashPayment,
  fetchStaffWalkInBookings,
  getApiErrorMessage,
} from '../api/client.ts'
import {
  formatCurrency,
  formatIsoTimeRange,
} from '../booking/format.ts'
import { formatIsoLongDate } from '../booking/dateUtils.ts'
import { walkInPaymentPath } from '../payment/paymentLink.ts'

function customerName(booking: StaffWalkInBooking): string {
  return `${booking.customer.firstName} ${booking.customer.lastName}`
}

export function StaffCashPage() {
  const [bookings, setBookings] = useState<StaffWalkInBooking[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selectedBooking, setSelectedBooking] =
    useState<StaffWalkInBooking | null>(null)
  const [collecting, setCollecting] = useState(false)
  const [cancellingBookingId, setCancellingBookingId] =
    useState<string | null>(null)

  const loadBookings = useCallback(async () => {
    setError(null)

    try {
      const response = await fetchStaffWalkInBookings()
      setBookings(response.bookings)
      setSelectedBooking((current) => {
        if (!current) {
          return null
        }

        return (
          response.bookings.find(
            (booking) => booking.bookingId === current.bookingId,
          ) ?? null
        )
      })
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBookings()
  }, [loadBookings])

  async function handleCollect() {
    if (!selectedBooking) {
      return
    }

    setCollecting(true)
    setError(null)
    setNotice(null)

    try {
      const result = await collectCashPayment(selectedBooking.bookingId)

      setNotice(
        `Recorded ${formatCurrency(
          result.payment.amountMinor,
          result.payment.currency,
        )} cash from ${customerName(selectedBooking)}.`,
      )
      setSelectedBooking(null)
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setCollecting(false)
    }
  }

  async function handleCancelPendingPayment(booking: StaffWalkInBooking) {
    setCancellingBookingId(booking.bookingId)
    setError(null)
    setNotice(null)

    try {
      await cancelPendingWalkInPayment(booking.bookingId)
      setNotice(
        `Cancelled pending online payment for ${customerName(booking)}. Cash can now be collected.`,
      )
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setCancellingBookingId(null)
    }
  }

  const outstandingCount = bookings.filter(
    (booking) => booking.paymentState !== 'paid',
  ).length

  return (
    <div className="staff-dashboard">
      <section className="staff-panel staff-cash-hero">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Cash desk</p>
            <h1>Cash collection</h1>
          </div>
          <span className="staff-count staff-count--cash">
            {outstandingCount} outstanding
          </span>
        </div>
        <p>
          Collect cash for eligible walk-in bookings. The amount due comes from
          the booking price snapshot and cannot be changed here. Cash collection
          records a successful payment without changing the booking status.
        </p>
      </section>

      {error ? (
        <p className="staff-alert" role="alert">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p className="staff-notice" role="status">
          {notice}
        </p>
      ) : null}

      {selectedBooking ? (
        <section className="staff-panel staff-cash-confirmation">
          <div className="staff-cash-confirmation__header">
            <p className="eyebrow">Confirm collection</p>
            <h2>Confirm cash received</h2>
          </div>
          <dl className="staff-facts staff-cash-facts">
            <div>
              <dt>Customer</dt>
              <dd>{customerName(selectedBooking)}</dd>
            </div>
            <div>
              <dt>Lane</dt>
              <dd>
                <span className="staff-lane-badge">
                  {selectedBooking.lane.name}
                </span>
              </dd>
            </div>
            <div className="staff-cash-amount-box">
              <dt>Amount due</dt>
              <dd className="staff-tender-amount">
                {formatCurrency(
                  selectedBooking.priceBreakdown.totalMinor,
                  selectedBooking.priceBreakdown.currency,
                )}
              </dd>
            </div>
          </dl>
          <div className="staff-cash-warning-wrap">
            <p className="staff-inline-status staff-cash-notice">
              Only confirm after the cash has been physically received.
            </p>
          </div>
          <div className="staff-cash-actions">
            <button
              className="staff-primary-button staff-cash-confirm-btn"
              type="button"
              disabled={collecting}
              onClick={() => {
                void handleCollect()
              }}
            >
              {collecting ? 'Recording cash...' : 'Confirm cash received'}
            </button>
            <button
              className="staff-secondary-button"
              type="button"
              disabled={collecting}
              onClick={() => {
                setSelectedBooking(null)
              }}
            >
              Cancel
            </button>
          </div>
        </section>
      ) : null}

      <section className="staff-panel">
        <div className="staff-panel__heading">
          <div>
            <h2>Walk-in bookings</h2>
          </div>
          <span className="staff-count">
            {bookings.length} booking{bookings.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading ? (
          <p role="status">Loading walk-in bookings...</p>
        ) : bookings.length === 0 ? (
          <p>No eligible walk-in bookings are available for collection.</p>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table staff-cash-table">
              <thead>
                <tr>
                  <th scope="col">Customer</th>
                  <th scope="col">Lane</th>
                  <th scope="col">Start</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Payment</th>
                  <th scope="col" className="staff-table__action">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody>
                {bookings.map((booking) => {
                  const paymentState = booking.paymentState

                  return (
                    <tr
                      key={booking.bookingId}
                      className={`staff-cash-row staff-cash-row--${paymentState}`}
                    >
                      <td>
                        <strong>{customerName(booking)}</strong>
                      </td>
                      <td>
                        <span className="staff-lane-badge">
                          {booking.lane.name}
                        </span>
                      </td>
                      <td>
                        <div className="staff-datetime-cell">
                          <span className="staff-date-text">
                            {formatIsoLongDate(
                              booking.startTime,
                              booking.timezone,
                            )}
                          </span>
                          <small className="staff-time-range">
                            {formatIsoTimeRange(
                              booking.startTime,
                              booking.endTime,
                              booking.timezone,
                            )}
                          </small>
                        </div>
                      </td>
                      <td>
                        <span className="staff-amount-text">
                          {formatCurrency(
                            booking.priceBreakdown.totalMinor,
                            booking.priceBreakdown.currency,
                          )}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`staff-status staff-status--${paymentState} ${paymentState === 'paid' ? 'is-active' : ''}`}
                        >
                          {paymentState === 'paid'
                            ? 'Paid'
                            : paymentState === 'pending'
                              ? 'Pending'
                              : 'Unpaid'}
                        </span>
                      </td>
                      <td className="staff-table__action">
                        {paymentState === 'paid' ? (
                          <small className="staff-paid-label">
                            {booking.payment?.paidAt
                              ? new Date(
                                  booking.payment.paidAt,
                                ).toLocaleString()
                              : 'Recorded'}
                          </small>
                        ) : paymentState === 'pending' ? (
                          <div className="staff-action-cluster">
                            <small className="staff-pending-label">
                              Payment pending
                            </small>
                            <button
                              className="staff-secondary-button staff-cancel-payment-btn"
                              type="button"
                              disabled={
                                cancellingBookingId === booking.bookingId
                              }
                              onClick={() => {
                                void handleCancelPendingPayment(booking)
                              }}
                            >
                              {cancellingBookingId === booking.bookingId
                                ? 'Cancelling...'
                                : 'Cancel online payment'}
                            </button>
                            <Link
                              className="staff-link"
                              to={walkInPaymentPath(
                                booking.onlinePaymentToken,
                              )}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Customer payment page
                            </Link>
                          </div>
                        ) : (
                          <div className="staff-action-cluster">
                            <button
                              className="staff-secondary-button staff-collect-cash-btn"
                              type="button"
                              onClick={() => {
                                setError(null)
                                setNotice(null)
                                setSelectedBooking(booking)
                              }}
                            >
                              Collect cash
                            </button>
                            <Link
                              className="staff-link"
                              to={walkInPaymentPath(
                                booking.onlinePaymentToken,
                              )}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Customer payment page
                            </Link>
                          </div>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
