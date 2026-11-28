import { useCallback, useEffect, useState } from 'react'
import type { StaffReportsResponse } from '@bowlbox/shared'

import {
  ApiClientError,
  fetchStaffReports,
  getApiErrorMessage,
} from '../api/client.ts'
import { formatCurrency } from '../booking/format.ts'
import { useStaffAuth } from './StaffAuthProvider.tsx'

function getPresetDates(days: number): { startDate: string; endDate: string } {
  const end = new Date()
  const start = new Date(end.getTime() - (days - 1) * 24 * 60 * 60 * 1000)

  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  }
}

export function StaffReportsPage() {
  const { hasPermission } = useStaffAuth()

  const [dateRange, setDateRange] = useState(() => getPresetDates(7))
  const [activeTab, setActiveTab] = useState<'booking' | 'revenue' | 'operations'>('booking')
  const [reports, setReports] = useState<StaffReportsResponse | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadReports = useCallback(
    async (start: string, end: string, signal?: AbortSignal) => {
      if (start > end) {
        setError('Start date cannot be after end date.')
        return
      }

      setLoading(true)
      setError(null)

      try {
        const data = await fetchStaffReports(
          { startDate: start, endDate: end },
          signal,
        )
        setReports(data)
      } catch (err) {
        // A superseded request (unmount, StrictMode remount, newer filter) is not an error.
        if (signal?.aborted || (err instanceof ApiClientError && err.code === 'aborted')) {
          return
        }
        setError(getApiErrorMessage(err))
      } finally {
        setLoading(false)
      }
    },
    [],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadReports(dateRange.startDate, dateRange.endDate, controller.signal)

    return () => {
      controller.abort()
    }
  }, [loadReports, dateRange])

  function handlePreset(days: number) {
    const preset = getPresetDates(days)
    setDateRange(preset)
  }

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault()
    void loadReports(dateRange.startDate, dateRange.endDate)
  }

  if (!hasPermission('reports.view')) {
    return (
      <section className="staff-panel">
        <p className="eyebrow">Access denied</p>
        <h1>Your role cannot open reports.</h1>
        <p>Ask a venue manager if you need reporting permissions.</p>
      </section>
    )
  }

  return (
    <div className="staff-dashboard">
      <section className="staff-panel staff-reports-header-panel">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Analytics & reports</p>
            <h1>Venue Operational Reports</h1>
            <p>
              Review booking distribution, realized revenue, and lane capacity
              utilization across date ranges.
            </p>
          </div>

          <button
            className="staff-secondary-button staff-refresh-btn"
            type="button"
            onClick={() => void loadReports(dateRange.startDate, dateRange.endDate)}
            disabled={loading}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {/* Date Filter Controls */}
        <form onSubmit={handleFilterSubmit} className="staff-reports-filter-form">
          <div className="staff-reports-date-inputs">
            <label className="staff-field">
              <span>Start date</span>
              <input
                type="date"
                value={dateRange.startDate}
                onChange={(e) =>
                  setDateRange((prev) => ({ ...prev, startDate: e.target.value }))
                }
                disabled={loading}
                required
              />
            </label>

            <label className="staff-field">
              <span>End date</span>
              <input
                type="date"
                value={dateRange.endDate}
                onChange={(e) =>
                  setDateRange((prev) => ({ ...prev, endDate: e.target.value }))
                }
                disabled={loading}
                required
              />
            </label>

            <button
              type="submit"
              className="staff-secondary-button staff-apply-dates-btn"
              disabled={loading}
            >
              Apply dates
            </button>
          </div>

          <div className="staff-reports-presets">
            <span className="staff-presets-label">Presets:</span>
            <button
              type="button"
              className="staff-filter-btn"
              onClick={() => handlePreset(1)}
              disabled={loading}
            >
              Today
            </button>
            <button
              type="button"
              className="staff-filter-btn"
              onClick={() => handlePreset(7)}
              disabled={loading}
            >
              Last 7 days
            </button>
            <button
              type="button"
              className="staff-filter-btn"
              onClick={() => handlePreset(30)}
              disabled={loading}
            >
              Last 30 days
            </button>
          </div>
        </form>

        {error ? (
          <div className="staff-alert" role="alert">
            <p>{error}</p>
          </div>
        ) : null}
      </section>

      {/* Tabs */}
      <nav className="staff-reports-tabs" aria-label="Report views">
        <button
          type="button"
          className={`staff-reports-tab ${activeTab === 'booking' ? 'is-active staff-primary-button' : 'staff-secondary-button'}`}
          onClick={() => setActiveTab('booking')}
          aria-selected={activeTab === 'booking'}
        >
          Bookings Report
        </button>
        <button
          type="button"
          className={`staff-reports-tab ${activeTab === 'revenue' ? 'is-active staff-primary-button' : 'staff-secondary-button'}`}
          onClick={() => setActiveTab('revenue')}
          aria-selected={activeTab === 'revenue'}
        >
          Revenue Report
        </button>
        <button
          type="button"
          className={`staff-reports-tab ${activeTab === 'operations' ? 'is-active staff-primary-button' : 'staff-secondary-button'}`}
          onClick={() => setActiveTab('operations')}
          aria-selected={activeTab === 'operations'}
        >
          Operations & Lane Utilization
        </button>
      </nav>

      {loading && !reports ? (
        <section className="staff-panel">
          <p role="status" className="staff-loading-indicator">
            Loading report data...
          </p>
        </section>
      ) : null}

      {reports ? (
        <>
          {activeTab === 'booking' ? (
            <section className="staff-panel">
              <div className="staff-panel__heading">
                <div>
                  <p className="eyebrow">Volume & status distribution</p>
                  <h2>Booking Summary</h2>
                  <p className="staff-meta-text">
                    {reports.dateRange.startDate} to {reports.dateRange.endDate} (
                    {reports.dateRange.daysCount} day
                    {reports.dateRange.daysCount === 1 ? '' : 's'}) &bull; Timezone:{' '}
                    {reports.timezone}
                  </p>
                </div>
                <span className="staff-count staff-count--highlight">
                  {`${reports.bookingReport.totalBookings} Total Bookings`}
                </span>
              </div>

              <dl className="staff-facts staff-booking-stats-grid">
                <div className="staff-metric-card">
                  <dt>Online Bookings</dt>
                  <dd>{reports.bookingReport.onlineBookings}</dd>
                </div>
                <div className="staff-metric-card">
                  <dt>Walk-in Bookings</dt>
                  <dd>{reports.bookingReport.walkInBookings}</dd>
                </div>
                <div className="staff-metric-card">
                  <dt>Completed</dt>
                  <dd>{reports.bookingReport.byStatus.completed}</dd>
                </div>
                <div className="staff-metric-card">
                  <dt>In Progress</dt>
                  <dd>{reports.bookingReport.byStatus.inProgress}</dd>
                </div>
                <div className="staff-metric-card">
                  <dt>Confirmed</dt>
                  <dd>{reports.bookingReport.byStatus.confirmed}</dd>
                </div>
                <div className="staff-metric-card">
                  <dt>Checked In</dt>
                  <dd>{reports.bookingReport.byStatus.checkedIn}</dd>
                </div>
                <div className="staff-metric-card staff-metric-card--warning">
                  <dt>Cancellations</dt>
                  <dd>{reports.bookingReport.cancellationCount}</dd>
                </div>
                <div className="staff-metric-card staff-metric-card--danger">
                  <dt>No-Shows</dt>
                  <dd>{reports.bookingReport.noShowCount}</dd>
                </div>
              </dl>

              <div className="staff-reports-section-title-wrap">
                <h3 className="staff-section-title">Daily Booking Breakdown</h3>
              </div>
              <div className="staff-table-wrap">
                <table className="staff-table staff-reports-table">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Total</th>
                      <th scope="col">Online</th>
                      <th scope="col">Walk-in</th>
                      <th scope="col">Completed</th>
                      <th scope="col">Cancelled</th>
                      <th scope="col">No-Show</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.bookingReport.dailyBreakdown.map((row) => (
                      <tr key={row.date}>
                        <td>
                          <strong className="staff-monospace-date">{row.date}</strong>
                        </td>
                        <td>
                          <span className="staff-table-metric">{row.total}</span>
                        </td>
                        <td>{row.online}</td>
                        <td>{row.walkIn}</td>
                        <td>
                          <span className="staff-metric-completed">{row.completed}</span>
                        </td>
                        <td>
                          <span className={row.cancelled > 0 ? 'staff-metric-cancelled' : ''}>
                            {row.cancelled}
                          </span>
                        </td>
                        <td>
                          <span className={row.noShow > 0 ? 'staff-metric-noshow' : ''}>
                            {row.noShow}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {activeTab === 'revenue' ? (
            <section className="staff-panel">
              <div className="staff-panel__heading">
                <div>
                  <p className="eyebrow">Financial performance</p>
                  <h2>Revenue Breakdown</h2>
                  <p className="staff-meta-text">
                    Successfully settled payments between {reports.dateRange.startDate} and{' '}
                    {reports.dateRange.endDate}. Pending holds and cancelled payments are
                    excluded.
                  </p>
                </div>
                <span className="staff-count staff-count--cash">
                  {`${reports.revenueReport.totalCount} Payment${reports.revenueReport.totalCount === 1 ? '' : 's'}`}
                </span>
              </div>

              <dl className="staff-facts staff-revenue-facts">
                <div className="staff-revenue-card staff-revenue-card--total">
                  <dt>Total Revenue</dt>
                  <dd className="staff-revenue-amount">
                    {formatCurrency(
                      reports.revenueReport.totalMinor,
                      reports.revenueReport.currency,
                    )}
                  </dd>
                </div>
                <div className="staff-revenue-card">
                  <dt>Cash Payments</dt>
                  <dd className="staff-revenue-subamount">
                    {formatCurrency(
                      reports.revenueReport.cashMinor,
                      reports.revenueReport.currency,
                    )}
                    <small className="staff-transaction-count">
                      {`${reports.revenueReport.cashCount} payment${reports.revenueReport.cashCount === 1 ? '' : 's'}`}
                    </small>
                  </dd>
                </div>
                <div className="staff-revenue-card">
                  <dt>Simulated Online Payments</dt>
                  <dd className="staff-revenue-subamount">
                    {formatCurrency(
                      reports.revenueReport.onlineMinor,
                      reports.revenueReport.currency,
                    )}
                    <small className="staff-transaction-count">
                      {`${reports.revenueReport.onlineCount} payment${reports.revenueReport.onlineCount === 1 ? '' : 's'}`}
                    </small>
                  </dd>
                </div>
              </dl>

              <div className="staff-reports-section-title-wrap">
                <h3 className="staff-section-title">Daily Revenue Breakdown</h3>
              </div>
              <div className="staff-table-wrap">
                <table className="staff-table staff-reports-table">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Cash Revenue</th>
                      <th scope="col">Online Revenue</th>
                      <th scope="col">Total Revenue</th>
                      <th scope="col">Transactions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reports.revenueReport.dailyBreakdown.map((row) => (
                      <tr key={row.date}>
                        <td>
                          <strong className="staff-monospace-date">{row.date}</strong>
                        </td>
                        <td>
                          {formatCurrency(row.cashMinor, reports.revenueReport.currency)}
                        </td>
                        <td>
                          {formatCurrency(row.onlineMinor, reports.revenueReport.currency)}
                        </td>
                        <td>
                          <strong className="staff-table-metric-highlight">
                            {formatCurrency(row.totalMinor, reports.revenueReport.currency)}
                          </strong>
                        </td>
                        <td>
                          <span className="staff-transaction-badge">
                            {row.paymentCount}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}

          {activeTab === 'operations' ? (
            <section className="staff-panel">
              <div className="staff-panel__heading">
                <div>
                  <p className="eyebrow">Venue utilization & capacity</p>
                  <h2>Operational Metrics</h2>
                  <p className="staff-meta-text">
                    {reports.dateRange.startDate} to {reports.dateRange.endDate}
                  </p>
                </div>
              </div>

              <dl className="staff-facts staff-operations-facts">
                <div className="staff-utilization-card">
                  <dt>Lane Utilization</dt>
                  <dd className="staff-utilization-rate">
                    {reports.operationalReport.laneUtilization.utilizationRatePercent}%
                  </dd>
                  <small className="staff-utilization-caption">
                    {reports.operationalReport.laneUtilization.utilizedMinutes} play mins /{' '}
                    {reports.operationalReport.laneUtilization.totalLaneCapacityMinutes} capacity mins
                  </small>
                </div>

                <div className="staff-metric-card">
                  <dt>Bowlers Served</dt>
                  <dd>{reports.operationalReport.bowlersServed}</dd>
                </div>

                <div className="staff-metric-card">
                  <dt>Rental Shoes Issued</dt>
                  <dd>{reports.operationalReport.shoesRented}</dd>
                </div>

                <div className="staff-metric-card">
                  <dt>Completed Matches</dt>
                  <dd>{reports.operationalReport.completedSessions}</dd>
                </div>

                <div className="staff-metric-card staff-metric-card--warning">
                  <dt>Cancelled Sessions</dt>
                  <dd>{reports.operationalReport.cancelledSessions}</dd>
                </div>

                <div className="staff-metric-card staff-metric-card--danger">
                  <dt>No-Shows</dt>
                  <dd>{reports.operationalReport.noShowSessions}</dd>
                </div>
              </dl>

              <div className="staff-channels-card">
                <h4 className="staff-channels-title">Booking Intake Channels</h4>
                <div className="staff-channels-grid">
                  <div className="staff-channel-box">
                    <span className="staff-channel-label">
                      Scheduled Online
                    </span>
                    <strong className="staff-channel-value">
                      {reports.operationalReport.walkInVsScheduled.scheduledOnline}
                    </strong>
                  </div>
                  <div className="staff-channel-box">
                    <span className="staff-channel-label">
                      Scheduled Walk-in
                    </span>
                    <strong className="staff-channel-value">
                      {reports.operationalReport.walkInVsScheduled.scheduledWalkIn}
                    </strong>
                  </div>
                  <div className="staff-channel-box">
                    <span className="staff-channel-label">
                      Immediate Walk-in
                    </span>
                    <strong className="staff-channel-value">
                      {reports.operationalReport.walkInVsScheduled.immediateWalkIn}
                    </strong>
                  </div>
                </div>
              </div>

              <p className="staff-formula-note">
                <strong>Utilization Formula:</strong>{' '}
                {reports.operationalReport.laneUtilization.formulaDescription} Operating hours:{' '}
                {reports.operationalReport.laneUtilization.totalOperatingHours}h total across 4 lanes.
              </p>
            </section>
          ) : null}
        </>
      ) : null}
    </div>
  )
}
