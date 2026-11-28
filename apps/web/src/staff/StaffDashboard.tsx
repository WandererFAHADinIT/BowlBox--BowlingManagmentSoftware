import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { StaffDashboardOverview, StaffPermission } from '@bowlbox/shared'

import {
  ApiClientError,
  fetchStaffDashboardOverview,
  getApiErrorMessage,
} from '../api/client.ts'
import { formatCurrency } from '../booking/format.ts'
import { useStaffAuth } from './StaffAuthProvider.tsx'

const permissionLabels: Record<StaffPermission, string> = {
  'staff.view': 'View team',
  'staff.manage': 'Manage team',
  'bookings.view': 'View bookings',
  'bookings.manage': 'Manage bookings',
  'bookings.transition': 'Move booking status',
  'payments.cash': 'Record cash payments',
  'lanes.view': 'View lanes',
  'lanes.manage': 'Manage lanes',
  'reports.view': 'View reports',
  'audit.view': 'View audit log',
}

export function StaffDashboard() {
  const { user, role, permissions, expiresAt, hasPermission } = useStaffAuth()
  const [overview, setOverview] = useState<StaffDashboardOverview | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const loadDashboard = useCallback(async (signal?: AbortSignal) => {
    setLoading(true)
    setError(null)

    try {
      const data = await fetchStaffDashboardOverview(signal)
      setOverview(data)
    } catch (err) {
      // A superseded request (unmount, StrictMode remount, newer filter) is not an error.
        if (signal?.aborted || (err instanceof ApiClientError && err.code === 'aborted')) {
        return
      }
      setError(getApiErrorMessage(err))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    void loadDashboard(controller.signal)

    return () => {
      controller.abort()
    }
  }, [loadDashboard])

  if (!user || !role) {
    return null
  }

  return (
    <div className="staff-dashboard">
      {/* 1. Operational Shift Overview Header */}
      <section className="staff-panel staff-welcome">
        <div className="staff-panel__heading">
          <div>
            <div className="staff-badge-row">
              <span className="eyebrow">Operational Overview</span>
              <span className="staff-pill staff-pill--live">Shift Active</span>
            </div>
            <h1>Welcome back, {user.displayName}.</h1>
            <p className="staff-lead">
              Your staff identity is active for this venue. Real-time booking,
              revenue, and lane occupancy are updated below.
            </p>
            {overview ? (
              <div className="staff-meta-row">
                <span>
                  Date: <strong>{overview.date}</strong>
                </span>
                <span className="staff-meta-separator" aria-hidden="true">&bull;</span>
                <span>
                  Timezone: <strong>{overview.timezone}</strong>
                </span>
                <span className="staff-meta-separator" aria-hidden="true">&bull;</span>
                <span>
                  Venue: <strong>{overview.venueName}</strong>
                </span>
              </div>
            ) : null}
          </div>

          <button
            className="staff-secondary-button staff-refresh-button"
            type="button"
            onClick={() => void loadDashboard()}
            disabled={loading}
          >
            <span className="staff-refresh-icon" aria-hidden="true">↻</span>
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        <dl className="staff-facts">
          <div className="staff-fact-card">
            <dt>Role</dt>
            <dd>
              <span className={`staff-role-badge staff-role-badge--${role}`}>
                {role}
              </span>
            </dd>
          </div>
          <div className="staff-fact-card">
            <dt>Email</dt>
            <dd>{user.email}</dd>
          </div>
          <div className="staff-fact-card">
            <dt>Session expires</dt>
            <dd>
              {expiresAt
                ? new Date(expiresAt).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    day: 'numeric',
                    month: 'short',
                  })
                : 'Unknown'}
            </dd>
          </div>
        </dl>

        {/* Quick Operational Jump Actions */}
        <div className="staff-quick-actions" aria-label="Operational quick actions">
          {hasPermission('bookings.manage') ? (
            <Link className="staff-quick-link" to="/staff/walk-ins">
              <span className="staff-quick-icon" aria-hidden="true">+</span>
              <span>Seat Walk-in</span>
            </Link>
          ) : null}
          {hasPermission('bookings.view') ? (
            <Link className="staff-quick-link" to="/staff/bookings">
              <span className="staff-quick-icon" aria-hidden="true">→</span>
              <span>Manage Bookings</span>
            </Link>
          ) : null}
          {hasPermission('payments.cash') ? (
            <Link className="staff-quick-link" to="/staff/cash">
              <span className="staff-quick-icon" aria-hidden="true">→</span>
              <span>Cash Register</span>
            </Link>
          ) : null}
          {hasPermission('lanes.view') ? (
            <Link className="staff-quick-link" to="/staff/lanes">
              <span className="staff-quick-icon" aria-hidden="true">→</span>
              <span>Lane Status</span>
            </Link>
          ) : null}
        </div>

        {error ? (
          <div className="staff-alert" style={{ marginTop: '1rem' }} role="alert">
            <p>{error}</p>
            <button
              className="staff-secondary-button"
              type="button"
              onClick={() => void loadDashboard()}
              style={{ marginTop: '0.5rem' }}
            >
              Retry
            </button>
          </div>
        ) : null}
      </section>

      {/* 2. Access & Permissions Summary */}
      <section className="staff-panel">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Access summary</p>
            <h2>Your permissions</h2>
          </div>
          <span className="staff-count">
            {permissions.length} permission
            {permissions.length === 1 ? '' : 's'}
          </span>
        </div>

        <ul className="staff-chip-list">
          {permissions.map((permission) => (
            <li key={permission}>{permissionLabels[permission]}</li>
          ))}
        </ul>
      </section>

      {loading && !overview ? (
        <section className="staff-panel">
          <p className="staff-inline-status" role="status">
            Loading operational metrics...
          </p>
        </section>
      ) : null}

      {overview ? (
        <>
          {/* 3. Today's Bookings & Roster Metrics */}
          <section className="staff-panel">
            <div className="staff-panel__heading">
              <div>
                <p className="eyebrow">Today's bookings</p>
                <h2>Booking Activity</h2>
              </div>
              <span className="staff-count">
                {`${overview.bookings.total} Total Booking${overview.bookings.total === 1 ? '' : 's'}`}
              </span>
            </div>

            {overview.bookings.total === 0 ? (
              <div className="staff-inline-status" style={{ marginTop: '1rem' }}>
                No bookings scheduled for today yet. Use the Walk-ins page to seat
                arriving guests.
              </div>
            ) : (
              <>
                <div className="staff-source-chips">
                  <span className="staff-chip staff-chip--online">
                    Online: {overview.bookings.online}
                  </span>
                  <span className="staff-chip staff-chip--walkin">
                    Walk-ins: {overview.bookings.walkIn}
                  </span>
                </div>

                <dl className="staff-facts staff-booking-stats-grid">
                  <div className="staff-metric-card">
                    <dt>Confirmed</dt>
                    <dd>{overview.bookings.confirmed}</dd>
                  </div>
                  <div className="staff-metric-card">
                    <dt>Checked In</dt>
                    <dd>{overview.bookings.checkedIn}</dd>
                  </div>
                  <div className="staff-metric-card">
                    <dt>In Progress</dt>
                    <dd>{overview.bookings.inProgress}</dd>
                  </div>
                  <div className="staff-metric-card">
                    <dt>Completed</dt>
                    <dd>{overview.bookings.completed}</dd>
                  </div>
                  <div className="staff-metric-card">
                    <dt>Cancelled</dt>
                    <dd>{overview.bookings.cancelled}</dd>
                  </div>
                  <div className="staff-metric-card">
                    <dt>No-Show</dt>
                    <dd>{overview.bookings.noShow}</dd>
                  </div>
                </dl>
              </>
            )}
          </section>

          {/* 4. Realized Financial Summary (Role Guarded) */}
          {overview.revenue ? (
            <section className="staff-panel">
              <div className="staff-panel__heading">
                <div>
                  <p className="eyebrow">Financial summary</p>
                  <h2>Today's Realized Revenue</h2>
                  <p className="staff-panel__subtext">
                    Includes only successful payments settled today. Pending holds,
                    failed transactions, and cancellations are excluded.
                  </p>
                </div>
                <span className="staff-count">
                  {`${overview.revenue.totalCount} Payment${overview.revenue.totalCount === 1 ? '' : 's'}`}
                </span>
              </div>

              <dl className="staff-facts staff-revenue-facts">
                <div className="staff-revenue-card staff-revenue-card--total">
                  <dt>Total Revenue</dt>
                  <dd className="staff-revenue-amount">
                    {formatCurrency(
                      overview.revenue.totalMinor,
                      overview.revenue.currency,
                    )}
                  </dd>
                </div>
                <div className="staff-revenue-card">
                  <dt>Cash Payments</dt>
                  <dd className="staff-revenue-subamount">
                    {formatCurrency(
                      overview.revenue.cashMinor,
                      overview.revenue.currency,
                    )}
                    <small className="staff-transaction-count">
                      {`${overview.revenue.cashCount} cash transaction${overview.revenue.cashCount === 1 ? '' : 's'}`}
                    </small>
                  </dd>
                </div>
                <div className="staff-revenue-card">
                  <dt>Simulated Online</dt>
                  <dd className="staff-revenue-subamount">
                    {formatCurrency(
                      overview.revenue.onlineMinor,
                      overview.revenue.currency,
                    )}
                    <small className="staff-transaction-count">
                      {`${overview.revenue.onlineCount} online transaction${overview.revenue.onlineCount === 1 ? '' : 's'}`}
                    </small>
                  </dd>
                </div>
              </dl>
            </section>
          ) : null}

          {/* 5. Floor Status: Configured 4-Lane Floor Overview */}
          <section className="staff-panel">
            <div className="staff-panel__heading">
              <div>
                <p className="eyebrow">Floor status</p>
                <h2>Lane Availability & Activity</h2>
              </div>
              <span className="staff-count">
                {`${overview.lanes.length} Lane${overview.lanes.length === 1 ? '' : 's'}`}
              </span>
            </div>

            <div className="staff-lane-grid staff-lane-grid--4lanes">
              {overview.lanes.map((lane) => {
                const effectiveClass = `is-${lane.effectiveState}`
                return (
                  <div key={lane.id} className="staff-lane-card">
                    <div className="staff-lane-card__heading">
                      <div>
                        <p className="eyebrow">Lane {lane.number}</p>
                        <h3>{lane.name}</h3>
                      </div>
                      <span className={`staff-lane-state ${effectiveClass}`}>
                        {lane.effectiveState.replace('_', ' ')}
                      </span>
                    </div>

                    {lane.activeBlock ? (
                      <div className="staff-lane-block-alert">
                        <span className="staff-block-badge">Maintenance</span>
                        <strong>Blocked for {lane.activeBlock.reason}</strong>
                        {lane.activeBlock.note ? (
                          <p className="staff-block-note">
                            {lane.activeBlock.note}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div className="staff-lane-ready-note">
                        <span className="staff-ready-dot" aria-hidden="true" />
                        <span>Ready for bowler check-in</span>
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        </>
      ) : null}
    </div>
  )
}
