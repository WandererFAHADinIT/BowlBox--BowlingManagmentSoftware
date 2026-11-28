import {
  useCallback,
  useEffect,
  useState,
} from 'react'
import type { StaffBooking } from '@bowlbox/shared'

import {
  cancelStaffBooking,
  checkInStaffBooking,
  completeStaffBookingSession,
  fetchStaffBookings,
  getApiErrorMessage,
  issueStaffBookingShoes,
  markStaffBookingNoShow,
  returnStaffBookingShoes,
  startStaffBookingSession,
} from '../api/client.ts'
import { formatIsoTimeRange } from '../booking/format.ts'
import { useStaffAuth } from './StaffAuthProvider.tsx'

function customerName(booking: StaffBooking): string {
  return `${booking.customer.firstName} ${booking.customer.lastName}`
}

function statusBadgeClass(status: string): string {
  switch (status) {
    case 'in_progress':
      return 'staff-status staff-status--in-progress is-active'
    case 'checked_in':
      return 'staff-status staff-status--checked-in is-active'
    case 'confirmed':
      return 'staff-status staff-status--confirmed'
    case 'completed':
      return 'staff-status staff-status--completed'
    case 'cancelled':
      return 'staff-status staff-status--cancelled is-inactive'
    case 'no_show':
      return 'staff-status staff-status--no-show is-inactive'
    default:
      return 'staff-status'
  }
}

function shoeBadgeText(state: string): string {
  switch (state) {
    case 'checked_out':
      return 'Shoes issued'
    case 'reserved':
      return 'Shoes reserved'
    case 'returned':
      return 'Shoes returned'
    default:
      return 'No shoes'
  }
}

export function StaffBookingsPage() {
  const { hasPermission } = useStaffAuth()
  const [bookings, setBookings] = useState<StaffBooking[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<string>('all')
  const [actionInProgress, setActionInProgress] = useState<string | null>(null)
  const [cancelModalBooking, setCancelModalBooking] =
    useState<StaffBooking | null>(null)
  const [cancelReason, setCancelReason] = useState('')

  const loadBookings = useCallback(async () => {
    setError(null)

    try {
      const response = await fetchStaffBookings()
      setBookings(response.bookings)
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadBookings()
  }, [loadBookings])

  async function handleCheckIn(booking: StaffBooking) {
    setActionInProgress(`${booking.bookingId}-check-in`)
    setError(null)
    setNotice(null)

    try {
      await checkInStaffBooking(booking.bookingId)
      setNotice(`Checked in ${customerName(booking)} on ${booking.lane.name}.`)
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setActionInProgress(null)
    }
  }

  async function handleStart(booking: StaffBooking) {
    setActionInProgress(`${booking.bookingId}-start`)
    setError(null)
    setNotice(null)

    try {
      await startStaffBookingSession(booking.bookingId)
      setNotice(`Started session for ${customerName(booking)} on ${booking.lane.name}.`)
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setActionInProgress(null)
    }
  }

  async function handleComplete(booking: StaffBooking) {
    setActionInProgress(`${booking.bookingId}-complete`)
    setError(null)
    setNotice(null)

    try {
      await completeStaffBookingSession(booking.bookingId)
      setNotice(
        `Completed session for ${customerName(booking)}. Lane ${booking.lane.name} is now cleaning.`,
      )
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setActionInProgress(null)
    }
  }

  async function handleIssueShoes(booking: StaffBooking) {
    setActionInProgress(`${booking.bookingId}-issue-shoes`)
    setError(null)
    setNotice(null)

    try {
      await issueStaffBookingShoes(booking.bookingId)
      setNotice(`Issued rental shoes to ${customerName(booking)}.`)
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setActionInProgress(null)
    }
  }

  async function handleReturnShoes(booking: StaffBooking) {
    setActionInProgress(`${booking.bookingId}-return-shoes`)
    setError(null)
    setNotice(null)

    try {
      await returnStaffBookingShoes(booking.bookingId)
      setNotice(`Recorded shoe return for ${customerName(booking)}.`)
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setActionInProgress(null)
    }
  }

  async function handleNoShow(booking: StaffBooking) {
    setActionInProgress(`${booking.bookingId}-no-show`)
    setError(null)
    setNotice(null)

    try {
      await markStaffBookingNoShow(booking.bookingId)
      setNotice(`Marked booking for ${customerName(booking)} as no-show.`)
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setActionInProgress(null)
    }
  }

  async function handleConfirmCancel() {
    if (!cancelModalBooking) {
      return
    }

    setActionInProgress(`${cancelModalBooking.bookingId}-cancel`)
    setError(null)
    setNotice(null)

    try {
      await cancelStaffBooking(cancelModalBooking.bookingId, cancelReason)
      setNotice(`Cancelled booking for ${customerName(cancelModalBooking)}.`)
      setCancelModalBooking(null)
      setCancelReason('')
      await loadBookings()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setActionInProgress(null)
    }
  }

  const filteredBookings = bookings.filter((booking) => {
    if (statusFilter === 'all') {
      return true
    }
    if (statusFilter === 'check-in-eligible') {
      return booking.actions.canCheckIn
    }
    return booking.status === statusFilter
  })

  return (
    <div className="staff-panel">
      <div className="staff-panel__heading">
        <div>
          <p className="eyebrow">Desk operations</p>
          <h1>Booking Lifecycle & Sessions</h1>
          <p>
            Check in arriving guests, start bowling sessions, manage shoes, and
            trigger post-match lane cleaning.
          </p>
        </div>
        <button
          className="staff-secondary-button staff-refresh-btn"
          type="button"
          onClick={() => void loadBookings()}
          disabled={loading}
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {notice ? (
        <p className="staff-notice" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="staff-alert" role="alert">
          {error}
        </p>
      ) : null}

      <div className="staff-filter-bar">
        <button
          className={`staff-filter-btn ${statusFilter === 'all' ? 'is-selected' : ''}`}
          type="button"
          onClick={() => setStatusFilter('all')}
        >
          All ({bookings.length})
        </button>
        <button
          className={`staff-filter-btn ${statusFilter === 'check-in-eligible' ? 'is-selected' : ''}`}
          type="button"
          onClick={() => setStatusFilter('check-in-eligible')}
        >
          Ready for check-in ({bookings.filter((b) => b.actions.canCheckIn).length})
        </button>
        <button
          className={`staff-filter-btn ${statusFilter === 'checked_in' ? 'is-selected' : ''}`}
          type="button"
          onClick={() => setStatusFilter('checked_in')}
        >
          Checked in ({bookings.filter((b) => b.status === 'checked_in').length})
        </button>
        <button
          className={`staff-filter-btn ${statusFilter === 'in_progress' ? 'is-selected' : ''}`}
          type="button"
          onClick={() => setStatusFilter('in_progress')}
        >
          In progress ({bookings.filter((b) => b.status === 'in_progress').length})
        </button>
        <button
          className={`staff-filter-btn ${statusFilter === 'confirmed' ? 'is-selected' : ''}`}
          type="button"
          onClick={() => setStatusFilter('confirmed')}
        >
          Confirmed ({bookings.filter((b) => b.status === 'confirmed').length})
        </button>
      </div>

      <div className="staff-table-wrap">
        <table className="staff-table staff-bookings-table">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Lane</th>
              <th scope="col">Guest</th>
              <th scope="col">Party</th>
              <th scope="col">Status</th>
              <th scope="col">Payment</th>
              <th scope="col">Shoes</th>
              <th scope="col" className="staff-table__action">
                Actions
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredBookings.length === 0 ? (
              <tr>
                <td colSpan={8} className="staff-table-empty">
                  {loading
                    ? 'Loading bookings...'
                    : 'No bookings match this filter.'}
                </td>
              </tr>
            ) : (
              filteredBookings.map((booking) => {
                const busy =
                  actionInProgress?.startsWith(booking.bookingId) ?? false

                return (
                  <tr key={booking.bookingId}>
                    <td className="staff-cell--time">
                      <strong>
                        {formatIsoTimeRange(
                          booking.startTime,
                          booking.endTime,
                          booking.timezone,
                        )}
                      </strong>
                    </td>
                    <td>
                      <span className="staff-lane-badge">{booking.lane.name}</span>
                    </td>
                    <td>
                      <div className="staff-guest-cell">
                        <strong>{customerName(booking)}</strong>
                        {booking.customer.phone ? (
                          <small className="staff-guest-phone">
                            {booking.customer.phone}
                          </small>
                        ) : null}
                      </div>
                    </td>
                    <td>
                      <span className="staff-party-badge">{booking.partySize}</span>
                    </td>
                    <td>
                      <span className={statusBadgeClass(booking.status)}>
                        {booking.status.replace('_', ' ')}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`staff-status staff-status--payment-${booking.paymentState} ${booking.paymentState === 'paid' ? 'is-active' : ''}`}
                      >
                        {booking.paymentState}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`staff-status staff-status--shoes-${booking.shoeState} ${booking.shoeState === 'checked_out' ? 'is-active' : ''}`}
                      >
                        {shoeBadgeText(booking.shoeState)}
                      </span>
                    </td>
                    <td className="staff-table__action">
                      <div className="staff-action-group">
                        {hasPermission('bookings.transition') && booking.status === 'confirmed' ? (
                          <button
                            className="staff-primary-button staff-action-btn"
                            type="button"
                            disabled={!booking.actions.canCheckIn || busy}
                            title={booking.actions.reasons?.checkIn}
                            onClick={() => void handleCheckIn(booking)}
                          >
                            Check in
                          </button>
                        ) : null}

                        {hasPermission('bookings.transition') && booking.status === 'checked_in' ? (
                          <button
                            className="staff-primary-button staff-action-btn staff-action-btn--start"
                            type="button"
                            disabled={!booking.actions.canStart || busy}
                            title={booking.actions.reasons?.start}
                            onClick={() => void handleStart(booking)}
                          >
                            Start
                          </button>
                        ) : null}

                        {hasPermission('bookings.transition') && booking.status === 'in_progress' ? (
                          <button
                            className="staff-primary-button staff-action-btn staff-action-btn--complete"
                            type="button"
                            disabled={!booking.actions.canComplete || busy}
                            onClick={() => void handleComplete(booking)}
                          >
                            Complete
                          </button>
                        ) : null}

                        {hasPermission('bookings.transition') && booking.actions.canIssueShoes ? (
                          <button
                            className="staff-secondary-button staff-action-btn"
                            type="button"
                            disabled={busy}
                            onClick={() => void handleIssueShoes(booking)}
                          >
                            Issue shoes
                          </button>
                        ) : null}

                        {hasPermission('bookings.transition') && booking.actions.canReturnShoes ? (
                          <button
                            className="staff-secondary-button staff-action-btn"
                            type="button"
                            disabled={busy}
                            onClick={() => void handleReturnShoes(booking)}
                          >
                            Return shoes
                          </button>
                        ) : null}

                        {hasPermission('bookings.manage') && booking.status === 'confirmed' ? (
                          <button
                            className="staff-secondary-button staff-action-btn staff-action-btn--noshow"
                            type="button"
                            disabled={!booking.actions.canMarkNoShow || busy}
                            title={booking.actions.reasons?.noShow}
                            onClick={() => void handleNoShow(booking)}
                          >
                            No-show
                          </button>
                        ) : null}

                        {hasPermission('bookings.manage') && booking.actions.canCancel ? (
                          <button
                            className="staff-text-button staff-action-btn staff-action-btn--cancel"
                            type="button"
                            disabled={busy}
                            onClick={() => setCancelModalBooking(booking)}
                          >
                            Cancel
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {cancelModalBooking ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-booking-dialog-title"
          className="staff-modal-backdrop"
        >
          <div className="staff-modal-panel">
            <div className="staff-modal-header">
              <span className="staff-modal-badge staff-modal-badge--danger">
                Cancellation
              </span>
              <h2 id="cancel-booking-dialog-title">Cancel booking?</h2>
            </div>
            <p className="staff-modal-text">
              Are you sure you want to cancel the booking for{' '}
              <strong>{customerName(cancelModalBooking)}</strong>? Any reserved
              shoes will be returned to stock.
            </p>
            <label className="staff-field staff-modal-field">
              <span>Reason (optional):</span>
              <input
                type="text"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Customer requested cancellation"
                className="staff-modal-input"
                autoFocus
              />
            </label>
            <div className="staff-modal-actions">
              <button
                className="staff-secondary-button"
                type="button"
                onClick={() => {
                  setCancelModalBooking(null)
                  setCancelReason('')
                }}
              >
                Keep booking
              </button>
              <button
                className="staff-primary-button staff-primary-button--danger"
                type="button"
                onClick={() => void handleConfirmCancel()}
              >
                Confirm cancellation
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  )
}
