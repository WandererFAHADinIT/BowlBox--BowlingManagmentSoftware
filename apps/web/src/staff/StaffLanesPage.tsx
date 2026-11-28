import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from 'react'
import type {
  LaneBlockReason,
  LaneStatus,
  StaffLane,
  StaffLaneBlock,
} from '@bowlbox/shared'

import {
  createLaneBlock,
  endLaneBlock,
  fetchStaffLanes,
  getApiErrorMessage,
  updateLaneStatus,
} from '../api/client.ts'
import { useStaffAuth } from './StaffAuthProvider.tsx'

const reasonLabels: Record<LaneBlockReason, string> = {
  cleaning: 'Cleaning',
  maintenance: 'Maintenance',
}

const stateLabels: Record<StaffLane['effectiveState'], string> = {
  inactive: 'Inactive',
  maintenance: 'Maintenance',
  cleaning: 'Cleaning',
  occupied: 'Occupied',
  available: 'Available',
}

const statusLabels: Record<LaneStatus, string> = {
  active: 'Active',
  inactive: 'Inactive',
  maintenance: 'Maintenance',
}

const statusOptions: LaneStatus[] = ['active', 'inactive', 'maintenance']

function pad(value: number): string {
  return String(value).padStart(2, '0')
}

function toDateTimeLocalValue(date: Date): string {
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}`
  )
}

function defaultRange() {
  const start = new Date()
  start.setSeconds(0, 0)
  start.setMinutes(start.getMinutes() + 5)
  const end = new Date(start.getTime() + 30 * 60_000)

  return {
    startAt: toDateTimeLocalValue(start),
    endAt: toDateTimeLocalValue(end),
  }
}

function formatBlockTime(value: string): string {
  return new Date(value).toLocaleString(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
  })
}

interface BlockFormState {
  laneId: string
  reason: LaneBlockReason
  startAt: string
  endAt: string
  note: string
}

export function StaffLanesPage() {
  const { hasPermission } = useStaffAuth()
  const canManage = hasPermission('lanes.manage')
  const [lanes, setLanes] = useState<StaffLane[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [busyLaneId, setBusyLaneId] = useState<string | null>(null)
  const [endingBlockId, setEndingBlockId] = useState<string | null>(null)
  const [form, setForm] = useState<BlockFormState>(() => ({
    laneId: '',
    reason: 'cleaning',
    ...defaultRange(),
    note: '',
  }))

  const loadLanes = useCallback(async () => {
    setError(null)

    try {
      const response = await fetchStaffLanes()
      setLanes(response.lanes)
      setForm((current) => ({
        ...current,
        laneId:
          current.laneId ||
          response.lanes[0]?.id ||
          '',
      }))
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadLanes()
  }, [loadLanes])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!form.laneId) {
      setError('Choose a lane before scheduling a block.')
      return
    }

    const start = new Date(form.startAt)
    const end = new Date(form.endAt)

    if (
      !Number.isFinite(start.getTime()) ||
      !Number.isFinite(end.getTime())
    ) {
      setError('Choose valid start and end times.')
      return
    }

    setSubmitting(true)
    setError(null)
    setNotice(null)

    try {
      await createLaneBlock(form.laneId, {
        reason: form.reason,
        startAt: start.toISOString(),
        endAt: end.toISOString(),
        note: form.note.trim() || null,
      })
      setNotice(
        `Scheduled ${reasonLabels[form.reason].toLowerCase()} for ${
          lanes.find((lane) => lane.id === form.laneId)?.name ?? 'the lane'
        }.`,
      )
      setForm((current) => ({
        ...current,
        note: '',
      }))
      await loadLanes()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  async function handleEndBlock(
    lane: StaffLane,
    block: StaffLaneBlock,
  ) {
    setEndingBlockId(block.id)
    setError(null)
    setNotice(null)

    try {
      await endLaneBlock(lane.id, block.id)
      setNotice(`Ended the ${reasonLabels[block.reason].toLowerCase()} block on ${lane.name}.`)
      await loadLanes()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setEndingBlockId(null)
    }
  }

  async function handleStatusChange(
    lane: StaffLane,
    status: LaneStatus,
  ) {
    setBusyLaneId(lane.id)
    setError(null)
    setNotice(null)

    try {
      await updateLaneStatus(lane.id, status)
      setNotice(`${lane.name} is now ${statusLabels[status].toLowerCase()}.`)
      await loadLanes()
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setBusyLaneId(null)
    }
  }

  // Calculate live floor breakdown
  const availableCount = lanes.filter((lane) => lane.effectiveState === 'available').length
  const occupiedCount = lanes.filter((lane) => lane.effectiveState === 'occupied').length
  const cleaningCount = lanes.filter((lane) => lane.effectiveState === 'cleaning').length
  const maintenanceCount = lanes.filter((lane) => lane.effectiveState === 'maintenance' || lane.effectiveState === 'inactive').length

  return (
    <div className="staff-dashboard">
      {/* 1. Lane Operations Header */}
      <section className="staff-panel staff-welcome">
        <div className="staff-panel__heading">
          <div>
            <div className="staff-badge-row">
              <span className="eyebrow">Lane operations</span>
              <span className="staff-pill staff-pill--live">Live Floor</span>
            </div>
            <h1>Lane operations</h1>
            <p className="staff-lead">
              Lane state combines administrative status, scheduled cleaning,
              maintenance blocks, and active bowler sessions. Blocks reserve the
              full interval to preserve booking consistency.
            </p>
          </div>
          <span className="staff-count">
            {lanes.length} lane{lanes.length === 1 ? '' : 's'} configured
          </span>
        </div>

        {/* Floor Status Quick Summary Bar */}
        <div className="staff-floor-summary" aria-label="Floor lane summary">
          <div className="staff-floor-pill staff-floor-pill--available">
            <span className="staff-floor-dot staff-floor-dot--available" aria-hidden="true" />
            <span>{availableCount} Available</span>
          </div>
          <div className="staff-floor-pill staff-floor-pill--occupied">
            <span className="staff-floor-dot staff-floor-dot--occupied" aria-hidden="true" />
            <span>{occupiedCount} Occupied</span>
          </div>
          <div className="staff-floor-pill staff-floor-pill--cleaning">
            <span className="staff-floor-dot staff-floor-dot--cleaning" aria-hidden="true" />
            <span>{cleaningCount} Cleaning</span>
          </div>
          <div className="staff-floor-pill staff-floor-pill--maintenance">
            <span className="staff-floor-dot staff-floor-dot--maintenance" aria-hidden="true" />
            <span>{maintenanceCount} Maintenance</span>
          </div>
        </div>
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

      {/* 2. 4-Lane Real-time Operational Grid */}
      <section className="staff-panel">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Real-time floor</p>
            <h2>Current lane states</h2>
          </div>
          <span className="staff-count">
            {lanes.length} Lane{lanes.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading ? (
          <p className="staff-inline-status" role="status">
            Loading lanes...
          </p>
        ) : lanes.length === 0 ? (
          <p className="staff-inline-status">
            No lanes are configured for this venue.
          </p>
        ) : (
          <div className="staff-lane-grid staff-lane-grid--4lanes">
            {lanes.map((lane) => (
              <article className="staff-lane-card" key={lane.id}>
                <div className="staff-lane-card__heading">
                  <div>
                    <p className="eyebrow">Lane {lane.number}</p>
                    <h3>{lane.name}</h3>
                  </div>
                  <span
                    className={`staff-lane-state is-${lane.effectiveState}`}
                  >
                    {stateLabels[lane.effectiveState]}
                  </span>
                </div>

                <dl className="staff-lane-facts">
                  <div>
                    <dt>Administrative status</dt>
                    <dd>{statusLabels[lane.status]}</dd>
                  </div>
                  <div>
                    <dt>Current block</dt>
                    <dd>
                      {lane.activeBlock
                        ? reasonLabels[lane.activeBlock.reason]
                        : 'None'}
                    </dd>
                  </div>
                </dl>

                {canManage ? (
                  <label className="staff-field staff-lane-admin-field">
                    <span>Set lane status</span>
                    <select
                      value={lane.status}
                      disabled={busyLaneId === lane.id}
                      onChange={(event) => {
                        void handleStatusChange(
                          lane,
                          event.target.value as LaneStatus,
                        )
                      }}
                    >
                      {statusOptions.map((status) => (
                        <option key={status} value={status}>
                          {statusLabels[status]}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}

                {lane.activeBlock ? (
                  <div className="staff-block staff-block--active">
                    <div>
                      <div className="staff-block-title">
                        <span className="staff-block-tag">
                          {reasonLabels[lane.activeBlock.reason]}
                        </span>
                        <strong>
                          {reasonLabels[lane.activeBlock.reason]} block
                        </strong>
                      </div>
                      <span className="staff-block-time">
                        {formatBlockTime(lane.activeBlock.startAt)} to{' '}
                        {formatBlockTime(lane.activeBlock.endAt)}
                      </span>
                      {lane.activeBlock.note ? (
                        <small className="staff-block-note">
                          {lane.activeBlock.note}
                        </small>
                      ) : null}
                    </div>
                    {canManage ? (
                      <button
                        className="staff-secondary-button staff-end-block-button"
                        type="button"
                        disabled={endingBlockId === lane.activeBlock.id}
                        onClick={() => {
                          void handleEndBlock(lane, lane.activeBlock!)
                        }}
                      >
                        {endingBlockId === lane.activeBlock.id
                          ? 'Ending...'
                          : 'End block'}
                      </button>
                    ) : null}
                  </div>
                ) : (
                  <p className="staff-inline-status staff-inline-status--clear">
                    <span className="staff-ready-dot" aria-hidden="true" />
                    No active cleaning or maintenance block.
                  </p>
                )}

                {lane.upcomingBlocks.length > 0 ? (
                  <div className="staff-upcoming-section">
                    <h4>Upcoming blocks</h4>
                    <ul className="staff-block-list">
                      {lane.upcomingBlocks.map((block) => (
                        <li key={block.id}>
                          <strong>{reasonLabels[block.reason]}</strong>
                          <span>
                            {formatBlockTime(block.startAt)} to{' '}
                            {formatBlockTime(block.endAt)}
                          </span>
                          {block.note ? <small>{block.note}</small> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </article>
            ))}
          </div>
        )}
      </section>

      {/* 3. Schedule Maintenance / Cleaning Block (Role Guarded) */}
      {canManage ? (
        <section className="staff-panel">
          <div className="staff-panel__heading">
            <div>
              <p className="eyebrow">Maintenance scheduler</p>
              <h2>Schedule a lane block</h2>
            </div>
            <span className="staff-count">Manager Access</span>
          </div>
          <p className="staff-panel__subtext">
            Cleaning and maintenance blocks reserve the lane without changing
            or cancelling any existing booking.
          </p>

          <form
            className="staff-form staff-form--grid staff-block-scheduler-form"
            onSubmit={handleCreate}
          >
            <label className="staff-field">
              <span>Lane</span>
              <select
                value={form.laneId}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    laneId: event.target.value,
                  }))
                }
                required
              >
                {lanes.map((lane) => (
                  <option key={lane.id} value={lane.id}>
                    {lane.name}
                  </option>
                ))}
              </select>
            </label>

            <label className="staff-field">
              <span>Reason</span>
              <select
                value={form.reason}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    reason: event.target.value as LaneBlockReason,
                  }))
                }
              >
                <option value="cleaning">Cleaning</option>
                <option value="maintenance">Maintenance</option>
              </select>
            </label>

            <label className="staff-field">
              <span>Starts</span>
              <input
                type="datetime-local"
                value={form.startAt}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    startAt: event.target.value,
                  }))
                }
                required
              />
            </label>

            <label className="staff-field">
              <span>Ends</span>
              <input
                type="datetime-local"
                value={form.endAt}
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    endAt: event.target.value,
                  }))
                }
                required
              />
            </label>

            <label className="staff-field staff-field--full">
              <span>Note</span>
              <input
                value={form.note}
                maxLength={500}
                placeholder="Optional context for the duty team (e.g. Pinsetter pin jam, ball return sanitization)"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    note: event.target.value,
                  }))
                }
              />
              <small>Optional context for the duty team.</small>
            </label>

            <div className="staff-form-submit-row">
              <button
                className="staff-primary-button"
                type="submit"
                disabled={submitting || lanes.length === 0}
              >
                {submitting ? 'Scheduling...' : 'Schedule block'}
              </button>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  )
}
