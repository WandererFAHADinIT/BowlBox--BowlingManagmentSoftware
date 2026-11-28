import {
  useEffect,
  useState,
  type FormEvent,
} from 'react'
import { Link } from 'react-router-dom'
import type {
  AvailabilityResponse,
  AvailabilitySlot,
  CreateWalkInBookingRequest,
  ShoeSelection,
  StaffLane,
  StaffWalkInBooking,
  VenueSettings,
} from '@bowlbox/shared'

import {
  createWalkInBooking,
  fetchAvailability,
  fetchStaffLanes,
  fetchVenue,
  getApiErrorMessage,
} from '../api/client.ts'
import {
  formatIsoLongDate,
  formatLongDate,
  getBookingWindowDates,
  getInitialBookingDate,
} from '../booking/dateUtils.ts'
import {
  formatCurrency,
  formatIsoTimeRange,
} from '../booking/format.ts'
import { walkInPaymentPath } from '../payment/paymentLink.ts'

type WalkInMode = 'scheduled' | 'immediate'

interface WalkInFormState {
  mode: WalkInMode
  laneId: string
  date: string
  startTime: string
  firstName: string
  lastName: string
  email: string
  phone: string
  partySize: number
  shoeRental: boolean
  staffNote: string
}

const initialForm: WalkInFormState = {
  mode: 'scheduled',
  laneId: '',
  date: '',
  startTime: '',
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  partySize: 2,
  shoeRental: false,
  staffNote: '',
}

function emptyShoeQuantities(venue: VenueSettings): Record<string, number> {
  return Object.fromEntries(venue.shoeSizes.map((shoe) => [shoe.size, 0]))
}

function shoeSelectionsFrom(
  quantities: Record<string, number>,
  enabled: boolean,
): ShoeSelection[] {
  if (!enabled) {
    return []
  }

  return Object.entries(quantities)
    .filter(([, quantity]) => quantity > 0)
    .map(([size, quantity]) => ({ size, quantity }))
}

function slotLabel(slot: AvailabilitySlot, timezone: string): string {
  return formatIsoTimeRange(slot.startTime, slot.endTime, timezone)
}

export function StaffWalkInPage() {
  const [venue, setVenue] = useState<VenueSettings | null>(null)
  const [lanes, setLanes] = useState<StaffLane[]>([])
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(
    null,
  )
  const [form, setForm] = useState<WalkInFormState>(initialForm)
  const [shoeQuantities, setShoeQuantities] = useState<Record<string, number>>(
    {},
  )
  const [loading, setLoading] = useState(true)
  const [availabilityLoading, setAvailabilityLoading] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [availabilityError, setAvailabilityError] = useState<string | null>(
    null,
  )
  const [notice, setNotice] = useState<string | null>(null)
  const [result, setResult] = useState<StaffWalkInBooking | null>(null)
  const [availabilityRefresh, setAvailabilityRefresh] = useState(0)

  useEffect(() => {
    let active = true

    async function load() {
      try {
        const [venueResponse, lanesResponse] = await Promise.all([
          fetchVenue(),
          fetchStaffLanes(),
        ])

        if (!active) {
          return
        }

        setVenue(venueResponse)
        setLanes(lanesResponse.lanes)
        setShoeQuantities(emptyShoeQuantities(venueResponse))
        setForm((current) => ({
          ...current,
          laneId:
            current.laneId ||
            lanesResponse.lanes.find((lane) => lane.status === 'active')?.id ||
            '',
          date: current.date || getInitialBookingDate(venueResponse),
        }))
      } catch (caught) {
        if (active) {
          setError(getApiErrorMessage(caught))
        }
      } finally {
        if (active) {
          setLoading(false)
        }
      }
    }

    void load()

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    if (!venue || form.mode !== 'scheduled' || !form.date) {
      setAvailability(null)
      setAvailabilityError(null)
      return
    }

    const controller = new AbortController()
    let active = true

    async function loadAvailability() {
      setAvailabilityLoading(true)
      setAvailabilityError(null)

      try {
        const response = await fetchAvailability(form.date, controller.signal)

        if (active) {
          setAvailability(response)
        }
      } catch (caught) {
        if (active && !(caught instanceof Error && caught.name === 'AbortError')) {
          setAvailabilityError(getApiErrorMessage(caught))
        }
      } finally {
        if (active) {
          setAvailabilityLoading(false)
        }
      }
    }

    void loadAvailability()

    return () => {
      active = false
      controller.abort()
    }
  }, [availabilityRefresh, form.date, form.mode, venue])

  if (loading) {
    return (
      <section className="staff-panel">
        <p className="staff-inline-status" role="status">
          Loading walk-in booking tools...
        </p>
      </section>
    )
  }

  if (!venue) {
    return (
      <section className="staff-panel">
        <p className="staff-alert" role="alert">
          {error ?? 'The venue could not be loaded.'}
        </p>
      </section>
    )
  }

  const activeLanes = lanes.filter((lane) => lane.status === 'active')
  const laneSlots =
    availability?.slots.filter((slot) => slot.laneId === form.laneId) ?? []
  const selectedSlot =
    laneSlots.find((slot) => slot.startTime === form.startTime) ?? null
  const shoeSelections = shoeSelectionsFrom(
    shoeQuantities,
    form.shoeRental,
  )
  const shoeQuantityTotal = shoeSelections.reduce(
    (total, selection) => total + selection.quantity,
    0,
  )
  const estimatedTotalMinor =
    venue.pricing.lanePerSessionMinor +
    shoeQuantityTotal * venue.pricing.shoeRentalPerPairMinor
  const bookingDates = getBookingWindowDates(venue)

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (!venue) {
      return
    }

    setError(null)
    setNotice(null)
    setResult(null)

    const firstName = form.firstName.trim()
    const lastName = form.lastName.trim()
    const email = form.email.trim()
    const phone = form.phone.trim()
    const staffNote = form.staffNote.trim()

    if (!form.laneId) {
      setError('Choose a lane before creating the walk-in.')
      return
    }

    if (!firstName || !lastName) {
      setError('Enter the customer first and last name.')
      return
    }

    if (
      !Number.isInteger(form.partySize) ||
      form.partySize < 1 ||
      form.partySize > venue.maxBowlersPerLane
    ) {
      setError(
        `Use a bowler count from 1 to ${venue.maxBowlersPerLane}.`,
      )
      return
    }

    if (form.mode === 'scheduled') {
      if (!selectedSlot) {
        setError('Choose an available start time.')
        return
      }

      if (!selectedSlot.available) {
        setError('That start time is no longer available.')
        return
      }
    }

    if (form.shoeRental && shoeSelections.length === 0) {
      setError('Choose at least one shoe size or turn off shoe rental.')
      return
    }

    if (shoeQuantityTotal > form.partySize) {
      setError('Shoe quantity cannot exceed the number of bowlers.')
      return
    }

    const customer = {
      firstName,
      lastName,
      ...(email ? { email } : {}),
      ...(phone ? { phone } : {}),
    }
    const baseRequest = {
      laneId: form.laneId,
      customer,
      partySize: form.partySize,
      shoeSelections,
      ...(staffNote ? { staffNote } : {}),
    }
    const request: CreateWalkInBookingRequest =
      form.mode === 'scheduled'
        ? {
            mode: 'scheduled',
            date: form.date,
            startTime: selectedSlot!.startTime,
            ...baseRequest,
          }
        : {
            mode: 'immediate',
            ...baseRequest,
          }

    setSubmitting(true)

    try {
      const booking = await createWalkInBooking(request)
      setResult(booking)
      setNotice(`Walk-in booking ${booking.bookingId} is confirmed.`)
      setForm((current) => ({
        ...current,
        firstName: '',
        lastName: '',
        email: '',
        phone: '',
        staffNote: '',
      }))
      setShoeQuantities(emptyShoeQuantities(venue))

      if (form.mode === 'scheduled') {
        setAvailabilityRefresh((current) => current + 1)
      }
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="staff-dashboard">
      {/* 1. Walk-In Intake Header */}
      <section className="staff-panel staff-welcome">
        <div className="staff-panel__heading">
          <div>
            <div className="staff-badge-row">
              <span className="eyebrow">Booking desk</span>
              <span className="staff-pill staff-pill--live">Walk-In Intake</span>
            </div>
            <h1>Walk-in booking</h1>
            <p className="staff-lead">
              Create a confirmed booking for arriving guests. Scheduled walk-ins
              use the standard slot grid; immediate walk-ins start at the next minute
              while preserving closing boundaries and lane maintenance.
            </p>
          </div>
          <span className="staff-count">
            {venue.playDurationMinutes} min play + {venue.cleanupDurationMinutes}{' '}
            min reset
          </span>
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

      {/* 2. Confirmed Walk-In Result Receipt */}
      {result ? (
        <section className="staff-panel staff-walkin-result">
          <div className="staff-panel__heading">
            <div>
              <p className="eyebrow">Walk-in confirmed</p>
              <h2>{result.bookingId}</h2>
            </div>
            <span className="staff-status is-active">Confirmed</span>
          </div>

          <dl className="staff-facts staff-walkin-facts">
            <div className="staff-fact-card">
              <dt>Customer</dt>
              <dd>
                {result.customer.firstName} {result.customer.lastName}
              </dd>
            </div>
            <div className="staff-fact-card">
              <dt>Lane</dt>
              <dd>{result.lane.name}</dd>
            </div>
            <div className="staff-fact-card">
              <dt>Start</dt>
              <dd>{formatIsoLongDate(result.startTime, result.timezone)}</dd>
            </div>
            <div className="staff-fact-card">
              <dt>Time</dt>
              <dd>
                {formatIsoTimeRange(
                  result.startTime,
                  result.endTime,
                  result.timezone,
                )}
              </dd>
            </div>
            <div className="staff-fact-card">
              <dt>Bowlers</dt>
              <dd>{result.partySize}</dd>
            </div>
            <div className="staff-fact-card">
              <dt>Total</dt>
              <dd className="staff-accent-value">
                {formatCurrency(
                  result.priceBreakdown.totalMinor,
                  result.priceBreakdown.currency,
                )}
              </dd>
            </div>
          </dl>

          <p className="staff-inline-status">
            This booking is confirmed without a payment record. Collect cash at
            the cash desk or share the secure online payment link below.
          </p>

          <div className="staff-walkin-result-actions">
            <Link
              className="staff-primary-button"
              to={walkInPaymentPath(result.onlinePaymentToken)}
              target="_blank"
              rel="noreferrer"
            >
              Open customer payment page
            </Link>
            <Link className="staff-secondary-button" to="/staff/cash">
              Go to Cash Desk &rarr;
            </Link>
          </div>
        </section>
      ) : null}

      {/* 3. Walk-In Intake Form */}
      <section className="staff-panel">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Front Desk Reservation</p>
            <h2>Create walk-in</h2>
          </div>
          <span className="staff-count">Fast Intake</span>
        </div>

        <form className="staff-form" onSubmit={handleSubmit}>
          {/* Step A: Session & Lane Timing */}
          <div className="staff-walkin-section">
            <h3 className="staff-section-title">1. Session & Lane Selection</h3>
            <div className="staff-form--grid">
              <label className="staff-field">
                <span>Start mode</span>
                <select
                  value={form.mode}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      mode: event.target.value as WalkInMode,
                      startTime: '',
                    }))
                  }
                >
                  <option value="scheduled">Scheduled slot</option>
                  <option value="immediate">Start now</option>
                </select>
              </label>

              <label className="staff-field">
                <span>Lane</span>
                <select
                  value={form.laneId}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      laneId: event.target.value,
                      startTime: '',
                    }))
                  }
                  required
                >
                  <option value="">Choose a lane</option>
                  {activeLanes.map((lane) => (
                    <option key={lane.id} value={lane.id}>
                      {lane.name}
                    </option>
                  ))}
                </select>
                <small>
                  {activeLanes.length === 0
                    ? 'No active lanes are available.'
                    : 'Inactive and maintenance lanes cannot accept walk-ins.'}
                </small>
              </label>

              {form.mode === 'scheduled' ? (
                <>
                  <label className="staff-field">
                    <span>Date</span>
                    <select
                      value={form.date}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          date: event.target.value,
                          startTime: '',
                        }))
                      }
                      required
                    >
                      {bookingDates.map((date) => (
                        <option key={date} value={date}>
                          {formatLongDate(date)}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="staff-field">
                    <span>Start time</span>
                    <select
                      value={form.startTime}
                      onChange={(event) =>
                        setForm((current) => ({
                          ...current,
                          startTime: event.target.value,
                        }))
                      }
                      required
                      disabled={availabilityLoading || !form.laneId}
                    >
                      <option value="">
                        {availabilityLoading
                          ? 'Checking availability...'
                          : 'Choose a start time'}
                      </option>
                      {laneSlots.map((slot) => (
                        <option
                          key={slot.startTime}
                          value={slot.startTime}
                          disabled={!slot.available}
                        >
                          {slotLabel(slot, venue.timezone)}
                          {slot.available ? '' : ' - unavailable'}
                        </option>
                      ))}
                    </select>
                    {availabilityError ? (
                      <small role="alert">{availabilityError}</small>
                    ) : null}
                  </label>
                </>
              ) : (
                <div className="staff-field staff-field--full">
                  <span>Start time</span>
                  <p className="staff-inline-status">
                    Starts at the next minute. The server calculates the exact
                    time and rejects sessions that would exceed closing time.
                  </p>
                </div>
              )}
            </div>
          </div>

          {/* Step B: Guest Details */}
          <div className="staff-walkin-section">
            <h3 className="staff-section-title">2. Guest Details</h3>
            <div className="staff-form--grid">
              <label className="staff-field">
                <span>First name</span>
                <input
                  value={form.firstName}
                  maxLength={80}
                  placeholder="e.g. Alex"
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      firstName: event.target.value,
                    }))
                  }
                  required
                />
              </label>

              <label className="staff-field">
                <span>Last name</span>
                <input
                  value={form.lastName}
                  maxLength={80}
                  placeholder="e.g. Mercer"
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      lastName: event.target.value,
                    }))
                  }
                  required
                />
              </label>

              <label className="staff-field">
                <span>Email (optional)</span>
                <input
                  type="email"
                  value={form.email}
                  placeholder="customer@example.com"
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      email: event.target.value,
                    }))
                  }
                />
              </label>

              <label className="staff-field">
                <span>Phone (optional)</span>
                <input
                  type="tel"
                  value={form.phone}
                  placeholder="+1 555-0199"
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      phone: event.target.value,
                    }))
                  }
                />
              </label>
            </div>
          </div>

          {/* Step C: Party Size & Shoe Equipment */}
          <div className="staff-walkin-section">
            <h3 className="staff-section-title">3. Party Size & Equipment</h3>
            <div className="staff-form--grid">
              <label className="staff-field">
                <span>Bowlers</span>
                <input
                  type="number"
                  min={1}
                  max={venue.maxBowlersPerLane}
                  value={form.partySize}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      partySize: Number(event.target.value),
                    }))
                  }
                  required
                />
                <small>Maximum {venue.maxBowlersPerLane} per lane.</small>
              </label>

              <label className="staff-field">
                <span>Shoe rental</span>
                <select
                  value={form.shoeRental ? 'yes' : 'no'}
                  onChange={(event) =>
                    setForm((current) => ({
                      ...current,
                      shoeRental: event.target.value === 'yes',
                    }))
                  }
                >
                  <option value="no">No shoes</option>
                  <option value="yes">Reserve shoes</option>
                </select>
              </label>
            </div>

            {form.shoeRental ? (
              <div className="staff-shoe-section">
                <div className="staff-shoe-header">
                  <h3>Shoe quantities</h3>
                  <span className="staff-count">
                    {shoeQuantityTotal} of {form.partySize} selected
                  </span>
                </div>
                <div className="staff-shoe-grid">
                  {venue.shoeSizes.map((shoe) => (
                    <label className="staff-field staff-shoe-card" key={shoe.size}>
                      <span>Size {shoe.size}</span>
                      <input
                        type="number"
                        min={0}
                        max={form.partySize}
                        value={shoeQuantities[shoe.size] ?? 0}
                        onChange={(event) =>
                          setShoeQuantities((current) => ({
                            ...current,
                            [shoe.size]: Number(event.target.value),
                          }))
                        }
                      />
                      <small>{shoe.inStock} in stock</small>
                    </label>
                  ))}
                </div>
              </div>
            ) : null}
          </div>

          {/* Step D: Notes & Submit */}
          <div className="staff-walkin-section">
            <h3 className="staff-section-title">4. Notes & Confirmation</h3>
            <label className="staff-field">
              <span>Staff note (optional)</span>
              <input
                value={form.staffNote}
                maxLength={500}
                placeholder="Internal shift note (e.g. VIP guest, requested bumpers)"
                onChange={(event) =>
                  setForm((current) => ({
                    ...current,
                    staffNote: event.target.value,
                  }))
                }
              />
            </label>
          </div>

          <div className="staff-panel__heading staff-walkin-summary-bar">
            <div>
              <p className="eyebrow">Estimated total</p>
              <h2 className="staff-total-heading">
                {formatCurrency(estimatedTotalMinor, venue.currency)}
              </h2>
            </div>
            <button
              className="staff-primary-button staff-walkin-submit-btn"
              type="submit"
              disabled={submitting || activeLanes.length === 0}
            >
              {submitting ? 'Creating walk-in...' : 'Create walk-in'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}
