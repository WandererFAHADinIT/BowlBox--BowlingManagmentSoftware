import { useCallback, useEffect, useState } from 'react'
import type { AuditEvent, AuditEventListResponse } from '@bowlbox/shared'

import {
  ApiClientError,
  fetchStaffAuditEvents,
  getApiErrorMessage,
} from '../api/client.ts'
import { useStaffAuth } from './StaffAuthProvider.tsx'

export function StaffAuditPage() {
  const { hasPermission } = useStaffAuth()

  const [events, setEvents] = useState<AuditEvent[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [totalPages, setTotalPages] = useState(1)
  const [limit] = useState(25)

  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [actionFilter, setActionFilter] = useState('')
  const [entityTypeFilter, setEntityTypeFilter] = useState('')

  const [expandedEventId, setExpandedEventId] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadAuditEvents = useCallback(
    async (
      currentPage: number,
      filters: {
        startDate?: string
        endDate?: string
        action?: string
        entityType?: string
      },
      signal?: AbortSignal,
    ) => {
      setLoading(true)
      setError(null)

      try {
        const response: AuditEventListResponse = await fetchStaffAuditEvents(
          {
            page: currentPage,
            limit,
            startDate: filters.startDate || undefined,
            endDate: filters.endDate || undefined,
            action: filters.action || undefined,
            entityType: filters.entityType || undefined,
          },
          signal,
        )

        setEvents(response.events)
        setTotal(response.total ?? response.events.length)
        setTotalPages(response.totalPages ?? 1)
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
    [limit],
  )

  useEffect(() => {
    const controller = new AbortController()
    void loadAuditEvents(
      page,
      {
        startDate,
        endDate,
        action: actionFilter,
        entityType: entityTypeFilter,
      },
      controller.signal,
    )

    return () => {
      controller.abort()
    }
  }, [loadAuditEvents, page, startDate, endDate, actionFilter, entityTypeFilter])

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault()
    setPage(1)
    void loadAuditEvents(1, {
      startDate,
      endDate,
      action: actionFilter,
      entityType: entityTypeFilter,
    })
  }

  function handleClearFilters() {
    setStartDate('')
    setEndDate('')
    setActionFilter('')
    setEntityTypeFilter('')
    setPage(1)
    void loadAuditEvents(1, {})
  }

  function toggleExpand(id: string) {
    setExpandedEventId((prev) => (prev === id ? null : id))
  }

  if (!hasPermission('audit.view')) {
    return (
      <section className="staff-panel">
        <p className="eyebrow">Access denied</p>
        <h1>Your role cannot open the audit log.</h1>
        <p>The audit log is restricted to managerial staff.</p>
      </section>
    )
  }

  return (
    <div className="staff-dashboard">
      <section className="staff-panel staff-audit-hero">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Compliance & security</p>
            <h1>System Audit Log</h1>
            <p>
              Append-only audit trail recording every state-changing operational,
              booking, lane, payment, and authentication event.
            </p>
          </div>

          <button
            className="staff-secondary-button staff-refresh-btn"
            type="button"
            onClick={() =>
              void loadAuditEvents(page, {
                startDate,
                endDate,
                action: actionFilter,
                entityType: entityTypeFilter,
              })
            }
            disabled={loading}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {/* Filter Toolbar */}
        <form onSubmit={handleFilterSubmit} className="staff-audit-filter-form">
          <div className="staff-audit-filter-grid">
            <label className="staff-field">
              <span>From Date</span>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                disabled={loading}
              />
            </label>

            <label className="staff-field">
              <span>To Date</span>
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                disabled={loading}
              />
            </label>

            <label className="staff-field">
              <span>Entity Type</span>
              <select
                value={entityTypeFilter}
                onChange={(e) => setEntityTypeFilter(e.target.value)}
                disabled={loading}
              >
                <option value="">All Entities</option>
                <option value="Booking">Booking</option>
                <option value="LaneBlock">LaneBlock</option>
                <option value="Payment">Payment</option>
                <option value="StaffUser">StaffUser</option>
                <option value="StaffSession">StaffSession</option>
              </select>
            </label>

            <label className="staff-field">
              <span>Action Name</span>
              <input
                type="text"
                placeholder="e.g. booking.session_started"
                value={actionFilter}
                onChange={(e) => setActionFilter(e.target.value)}
                disabled={loading}
              />
            </label>
          </div>

          <div className="staff-audit-filter-actions">
            <button
              type="submit"
              className="staff-secondary-button staff-audit-submit-btn"
              disabled={loading}
            >
              Filter
            </button>

            {startDate || endDate || actionFilter || entityTypeFilter ? (
              <button
                type="button"
                className="staff-text-button staff-audit-clear-btn"
                onClick={handleClearFilters}
                disabled={loading}
              >
                Clear filters
              </button>
            ) : null}
          </div>
        </form>

        {error ? (
          <div className="staff-alert" role="alert">
            <p>{error}</p>
          </div>
        ) : null}
      </section>

      <section className="staff-panel">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Event history</p>
            <h2>Recorded Events</h2>
          </div>
          <span className="staff-count staff-count--highlight">
            {`${total} Event${total === 1 ? '' : 's'}`}
          </span>
        </div>

        {loading && events.length === 0 ? (
          <p role="status" className="staff-loading-indicator">
            Loading audit events...
          </p>
        ) : null}

        {!loading && events.length === 0 ? (
          <div className="staff-inline-status staff-empty-state">
            No audit events found matching the criteria.
          </div>
        ) : null}

        {events.length > 0 ? (
          <>
            <div className="staff-table-wrap">
              <table className="staff-table staff-audit-table">
                <thead>
                  <tr>
                    <th scope="col">Timestamp</th>
                    <th scope="col">Actor</th>
                    <th scope="col">Action</th>
                    <th scope="col">Entity</th>
                    <th scope="col">Entity ID</th>
                    <th scope="col" className="staff-table__action">
                      Details
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {events.map((event) => {
                    const isExpanded = expandedEventId === event.id
                    const actorName =
                      event.actorDisplayName ??
                      (event.actorRole ? `Staff (${event.actorRole})` : 'System')
                    const dateFormatted = new Date(event.createdAt).toLocaleString()

                    return (
                      <tr key={event.id} className={isExpanded ? 'is-expanded' : ''}>
                        <td className="staff-cell--timestamp">
                          <span className="staff-monospace-date">
                            {dateFormatted}
                          </span>
                        </td>
                        <td>
                          <div className="staff-actor-cell">
                            <strong>{actorName}</strong>
                            {event.actorRole ? (
                              <span className={`staff-role-badge staff-role-badge--${event.actorRole}`}>
                                {event.actorRole}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <span className="staff-audit-action-pill">
                            {event.action}
                          </span>
                        </td>
                        <td>
                          <span className="staff-entity-type-badge">
                            {event.entityType}
                          </span>
                        </td>
                        <td>
                          <span
                            className="staff-entity-id-chip"
                            title={event.entityId ?? undefined}
                          >
                            {event.entityId ? event.entityId.slice(0, 8) + '…' : '—'}
                          </span>
                        </td>
                        <td className="staff-table__action">
                          <button
                            type="button"
                            className="staff-secondary-button staff-inspect-btn"
                            onClick={() => toggleExpand(event.id)}
                            aria-expanded={isExpanded}
                          >
                            {isExpanded ? 'Hide' : 'Inspect'}
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Expanded Event Details Panel */}
            {expandedEventId ? (() => {
              const selected = events.find((e) => e.id === expandedEventId)
              if (!selected) return null

              return (
                <div className="staff-audit-inspector-panel">
                  <div className="staff-audit-inspector-header">
                    <div>
                      <span className="eyebrow">Inspector view</span>
                      <strong className="staff-audit-inspector-title">
                        Event Details &bull; {selected.action}
                      </strong>
                    </div>
                    <button
                      type="button"
                      className="staff-secondary-button staff-inspector-close-btn"
                      onClick={() => setExpandedEventId(null)}
                    >
                      Close
                    </button>
                  </div>
                  <p className="staff-audit-inspector-meta">
                    Event ID: {selected.id} &bull; Timestamp: {selected.createdAt}
                  </p>
                  <pre className="staff-audit-json-viewer">
                    {JSON.stringify(selected.details, null, 2)}
                  </pre>
                </div>
              )
            })() : null}

            {/* Pagination Controls */}
            {totalPages > 1 ? (
              <div className="staff-pagination-bar">
                <button
                  type="button"
                  className="staff-secondary-button staff-pagination-btn"
                  disabled={page <= 1 || loading}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </button>
                <span className="staff-pagination-counter">
                  Page <strong>{page}</strong> of <strong>{totalPages}</strong>
                </span>
                <button
                  type="button"
                  className="staff-secondary-button staff-pagination-btn"
                  disabled={page >= totalPages || loading}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  Next
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </div>
  )
}
