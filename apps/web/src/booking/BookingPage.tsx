import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'

import {
  getZonedParts,
  parseTimeToMinutes,
  type AvailabilityResponse,
  type BookingDetails as BookingDetailsResponse,
  type BookingHoldRequest,
  type BookingHoldResponse,
  type BookingStartTime,
  type CheckoutResponse,
  type Lane,
  type PaymentCompletionResponse,
  type ShoeSelection,
  type SimulatedPaymentOutcome,
  type VenueSettings,
} from '@bowlbox/shared'

import {
  ApiClientError,
  completeSimulatedPayment,
  createBookingHold,
  fetchAvailability,
  fetchBooking,
  fetchVenue,
  getApiErrorMessage,
  initiateCheckout,
} from '../api/client.ts'
import { BookingCheckout } from './BookingCheckout.tsx'
import { BookingConfirmation } from './BookingConfirmation.tsx'
import { BookingDetails } from './BookingDetails.tsx'
import { BookingSummary } from './BookingSummary.tsx'
import { DateSelector } from './DateSelector.tsx'
import { getInitialBookingDate } from './dateUtils.ts'
import { formatTimeLabel } from './format.ts'
import { LaneSelector, type LaneOption } from './LaneSelector.tsx'
import { calculateBookingPrice } from './pricing.ts'
import { TimeSlotSelector, type TimeSlotOption } from './TimeSlotSelector.tsx'
import type { BookingDetailsValues, BookingFormErrors } from './types.ts'
import { hasBookingFormErrors, validateBookingDetails } from './validation.ts'
import { VenueHeader } from './VenueHeader.tsx'
import { VenueHero } from './VenueHero.tsx'
import { BrandMark, Wordmark } from '../ui/BrandMark.tsx'

import './booking.css'

function createInitialDetails(venue: VenueSettings): BookingDetailsValues {
  const partySize = Math.min(2, venue.maxBowlersPerLane)

  return {
    partySize,
    customer: {
      firstName: '',
      lastName: '',
      email: '',
      phone: '',
    },
    shoeRental: false,
    shoeSizes: Array.from({ length: partySize }, () => ''),
  }
}

function createEmptyErrors(): BookingFormErrors {
  return { shoeSizes: {} }
}

function createShoeSelections(details: BookingDetailsValues): ShoeSelection[] {
  if (!details.shoeRental) {
    return []
  }

  const quantities = new Map<string, number>()

  for (let index = 0; index < details.partySize; index += 1) {
    const size = details.shoeSizes[index]

    if (size) {
      quantities.set(size, (quantities.get(size) ?? 0) + 1)
    }
  }

  return Array.from(quantities, ([size, quantity]) => ({ size, quantity }))
}

function SiteFooter({ venue }: { venue: VenueSettings }) {
  return (
    <footer className="site-footer">
      <div className="site-footer__inner">
        <a className="site-footer__brand" href="/" aria-label="BowlBox home">
          <BrandMark size={26} />
          <Wordmark />
        </a>
        <p>
          {venue.name} · Open daily {formatTimeLabel(parseTimeToMinutes(venue.openingTime))} –{' '}
          {formatTimeLabel(parseTimeToMinutes(venue.closingTime))} · {venue.lanes.length} lanes
        </p>
      </div>
    </footer>
  )
}

interface PageStateProps {
  title: string
  description: string
  error?: string | null
  onRetry?: () => void
}

function PageState({ title, description, error, onRetry }: PageStateProps) {
  return (
    <div className="booking-page">
      <main className="page-state">
        <section className={`page-state__card${error ? ' is-error' : ' is-loading'}`} aria-live="polite">
          <BrandMark size={44} />
          <p className="eyebrow">BowlBox</p>
          <h1>{title}</h1>
          <p className="confirmation-lede">{description}</p>
          {error ? (
            <p className="field-error" role="alert">
              {error}
            </p>
          ) : null}
          {onRetry ? (
            <div className="page-state__actions">
              <button className="button button--primary" type="button" onClick={onRetry}>
                Try again
              </button>
              <a className="button button--secondary" href="/">
                Back to BowlBox
              </a>
            </div>
          ) : (
            <span className="bb-spinner" aria-hidden="true" />
          )}
        </section>
      </main>
    </div>
  )
}

export function BookingPage() {
  const [venue, setVenue] = useState<VenueSettings | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    setLoadError(null)

    fetchVenue(controller.signal)
      .then((response) => {
        if (active) {
          setVenue(response)
        }
      })
      .catch((error: unknown) => {
        if (active && !controller.signal.aborted) {
          setLoadError(getApiErrorMessage(error))
        }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [reloadKey])

  function handleRetry() {
    setVenue(null)
    setReloadKey((current) => current + 1)
  }

  if (!venue) {
    return (
      <PageState
        title={loadError ? 'The lanes are temporarily unavailable.' : 'Loading the lanes…'}
        description={
          loadError
            ? 'Start the BowlBox API and try again.'
            : 'Fetching the latest venue settings and live availability.'
        }
        error={loadError}
        onRetry={loadError ? handleRetry : undefined}
      />
    )
  }

  return <BookingFlow venue={venue} />
}

function BookingFlow({ venue }: { venue: VenueSettings }) {
  const [selectedDate, setSelectedDate] = useState(() =>
    getInitialBookingDate(venue),
  )
  const [selectedStart, setSelectedStart] = useState<BookingStartTime | null>(null)
  const [selectedLaneId, setSelectedLaneId] = useState<string | null>(null)
  const [details, setDetails] = useState<BookingDetailsValues>(() =>
    createInitialDetails(venue),
  )
  const [errors, setErrors] = useState<BookingFormErrors>(createEmptyErrors)
  const [availability, setAvailability] = useState<AvailabilityResponse | null>(null)
  const [availabilityLoading, setAvailabilityLoading] = useState(true)
  const [availabilityError, setAvailabilityError] = useState<string | null>(null)
  const [availabilityReloadKey, setAvailabilityReloadKey] = useState(0)
  const [isSubmittingHold, setIsSubmittingHold] = useState(false)
  const [hold, setHold] = useState<BookingHoldResponse | null>(null)
  const [holdLane, setHoldLane] = useState<Lane | null>(null)
  const [checkout, setCheckout] = useState<CheckoutResponse | null>(null)
  const [paymentResult, setPaymentResult] =
    useState<PaymentCompletionResponse | null>(null)
  const [finalBooking, setFinalBooking] = useState<BookingDetailsResponse | null>(
    null,
  )
  const [isCheckingOut, setIsCheckingOut] = useState(false)
  const [isCompletingPayment, setIsCompletingPayment] =
    useState<SimulatedPaymentOutcome | null>(null)
  const [checkoutError, setCheckoutError] = useState<string | null>(null)
  const [paymentError, setPaymentError] = useState<string | null>(null)
  const [holdExpiredByServer, setHoldExpiredByServer] = useState(false)
  const [isConfirmingBooking, setIsConfirmingBooking] = useState(false)
  const [confirmationError, setConfirmationError] = useState<string | null>(null)
  const submittingHoldRef = useRef(false)
  const checkingOutRef = useRef(false)
  const completingPaymentRef = useRef(false)
  const confirmingBookingRef = useRef(false)

  useEffect(() => {
    const controller = new AbortController()
    let active = true

    setAvailabilityLoading(true)
    setAvailabilityError(null)

    fetchAvailability(selectedDate, controller.signal)
      .then((response) => {
        if (active) {
          setAvailability(response)
          setAvailabilityLoading(false)
        }
      })
      .catch((error: unknown) => {
        if (active && !controller.signal.aborted) {
          setAvailability(null)
          setAvailabilityError(getApiErrorMessage(error))
          setAvailabilityLoading(false)
        }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [availabilityReloadKey, selectedDate])

  const timeOptions = useMemo<TimeSlotOption[]>(() => {
    if (!availability || availability.date !== selectedDate) {
      return []
    }

    const options = new Map<string, TimeSlotOption>()

    for (const slot of availability.slots) {
      const existing = options.get(slot.startTime)

      if (existing) {
        existing.available = existing.available || slot.available
        continue
      }

      const parts = getZonedParts(new Date(slot.startTime), venue.timezone)

      options.set(slot.startTime, {
        slot: {
          minutesFromMidnight: parts.hour * 60 + parts.minute,
          startTime: slot.startTime,
          endTime: slot.endTime,
          cleanupEndTime: slot.cleanupEndTime,
        },
        available: slot.available,
      })
    }

    return Array.from(options.values()).sort(
      (left, right) =>
        new Date(left.slot.startTime).getTime() - new Date(right.slot.startTime).getTime(),
    )
  }, [availability, selectedDate, venue.timezone])

  const laneAvailability = useMemo(() => {
    const availabilityByLane = new Map<string, boolean>()

    if (!availability || !selectedStart) {
      return availabilityByLane
    }

    for (const slot of availability.slots) {
      if (slot.startTime === selectedStart.startTime) {
        availabilityByLane.set(slot.laneId, slot.available)
      }
    }

    return availabilityByLane
  }, [availability, selectedStart])

  const laneOptions = useMemo<LaneOption[]>(
    () =>
      venue.lanes.map((lane) => ({
        lane,
        available: laneAvailability.get(lane.id) === true,
      })),
    [laneAvailability, venue.lanes],
  )

  const selectedLane = selectedLaneId
    ? venue.lanes.find((lane) => lane.id === selectedLaneId) ?? null
    : null

  const price = useMemo(
    () => calculateBookingPrice(venue, details.partySize, details.shoeRental),
    [venue, details.partySize, details.shoeRental],
  )

  const shoeSelections = useMemo(() => createShoeSelections(details), [details])
  const customer = useMemo(
    () => ({
      firstName: details.customer.firstName.trim(),
      lastName: details.customer.lastName.trim(),
      email: details.customer.email.trim(),
      phone: details.customer.phone.trim(),
    }),
    [details.customer],
  )

  function handleDateSelect(date: string) {
    if (date === selectedDate) {
      return
    }

    setSelectedDate(date)
    setSelectedStart(null)
    setSelectedLaneId(null)
    setErrors((current) => ({
      ...current,
      time: undefined,
      lane: undefined,
      form: undefined,
    }))
  }

  function handleTimeSelect(slot: BookingStartTime) {
    setSelectedStart(slot)
    setSelectedLaneId(null)
    setErrors((current) => ({
      ...current,
      time: undefined,
      lane: undefined,
      form: undefined,
    }))
  }

  function handleLaneSelect(laneId: string) {
    if (laneAvailability.get(laneId) !== true) {
      return
    }

    setSelectedLaneId(laneId)
    setErrors((current) => ({
      ...current,
      lane: undefined,
      form: undefined,
    }))
  }

  function handleDetailsChange(next: BookingDetailsValues) {
    setDetails(next)
    setErrors((current) => ({
      ...current,
      firstName: undefined,
      lastName: undefined,
      email: undefined,
      phone: undefined,
      shoeSizes: {},
      form: undefined,
    }))
  }

  function handleAvailabilityRetry() {
    setSelectedStart(null)
    setSelectedLaneId(null)
    setAvailabilityReloadKey((current) => current + 1)
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()

    if (submittingHoldRef.current) {
      return
    }

    const nextErrors = validateBookingDetails(details)

    if (!selectedStart) {
      nextErrors.time = 'Choose a start time to continue.'
    }

    if (!selectedLaneId || !selectedLane) {
      nextErrors.lane = 'Choose an available lane to continue.'
    } else if (laneAvailability.get(selectedLaneId) !== true) {
      nextErrors.lane = 'That lane is no longer available. Please choose another.'
    }

    if (!selectedStart || !selectedLane || hasBookingFormErrors(nextErrors)) {
      nextErrors.form =
        !selectedStart || !selectedLane
          ? 'Choose your date, time, and lane, then complete your details.'
          : 'Please complete the highlighted details to continue.'

      setErrors(nextErrors)

      const targetId = !selectedStart
        ? 'time-heading'
        : !selectedLane
          ? 'lane-heading'
          : 'details-heading'

      window.requestAnimationFrame(() => {
        document.getElementById(targetId)?.scrollIntoView({ block: 'center' })
      })

      return
    }

    const request: BookingHoldRequest = {
      venueId: venue.id,
      laneId: selectedLane.id,
      date: selectedDate,
      startTime: selectedStart.startTime,
      partySize: details.partySize,
      customer,
      shoeSelections,
    }

    submittingHoldRef.current = true
    setIsSubmittingHold(true)
    setErrors(createEmptyErrors())

    try {
      const response = await createBookingHold(request)

      setHold(response)
      setHoldLane(selectedLane)
      setCheckout(null)
      setPaymentResult(null)
      setCheckoutError(null)
      setPaymentError(null)
      setConfirmationError(null)
      setHoldExpiredByServer(false)
      setAvailabilityReloadKey((current) => current + 1)
      window.scrollTo({ top: 0, behavior: 'auto' })
    } catch (error) {
      const code = error instanceof ApiClientError ? error.code : undefined
      const message = getApiErrorMessage(error)

      setErrors((current) => ({
        ...current,
        form: message,
        lane:
          code === 'lane_conflict'
            ? 'That lane was just taken. Please choose another available lane.'
            : current.lane,
      }))

      if (code === 'lane_conflict') {
        setSelectedLaneId(null)
        setAvailabilityReloadKey((current) => current + 1)
      }
    } finally {
      submittingHoldRef.current = false
      setIsSubmittingHold(false)
    }
  }

  async function handleCheckout() {
    if (!hold || checkingOutRef.current) {
      return
    }

    checkingOutRef.current = true
    setIsCheckingOut(true)
    setCheckoutError(null)
    setPaymentError(null)
    setConfirmationError(null)

    try {
      const response = await initiateCheckout(hold.holdId)

      setCheckout(response)
      setPaymentResult(null)
    } catch (error) {
      const code = error instanceof ApiClientError ? error.code : undefined

      if (code === 'hold_expired' || code === 'booking_not_checkoutable') {
        setHoldExpiredByServer(true)
      } else {
        setCheckoutError(getApiErrorMessage(error))
      }
    } finally {
      checkingOutRef.current = false
      setIsCheckingOut(false)
    }
  }

  async function loadFinalBooking(bookingId: string) {
    if (confirmingBookingRef.current) {
      return
    }

    confirmingBookingRef.current = true
    setIsConfirmingBooking(true)
    setConfirmationError(null)

    try {
      const booking = await fetchBooking(bookingId)

      if (booking.status !== 'confirmed') {
        setConfirmationError(
          'The payment is complete, but the booking is not confirmed yet. Please retry confirmation.',
        )
        return
      }

      setFinalBooking(booking)
      window.scrollTo({ top: 0, behavior: 'auto' })
    } catch (error) {
      setConfirmationError(getApiErrorMessage(error))
    } finally {
      confirmingBookingRef.current = false
      setIsConfirmingBooking(false)
    }
  }

  async function handleSimulatePayment(outcome: SimulatedPaymentOutcome) {
    if (!checkout || completingPaymentRef.current) {
      return
    }

    const paymentId =
      paymentResult?.payment.paymentId ??
      checkout.nextAction?.paymentId ??
      checkout.payment.paymentId

    completingPaymentRef.current = true
    setIsCompletingPayment(outcome)
    setPaymentError(null)

    try {
      const response = await completeSimulatedPayment(paymentId, outcome)

      setPaymentResult(response)

      if (response.payment.status === 'succeeded') {
        if (!response.bookingId) {
          throw new ApiClientError(
            'invalid_checkout_response',
            'Payment completed, but the booking confirmation identifier was missing.',
          )
        }

        await loadFinalBooking(response.bookingId)
      }
    } catch (error) {
      if (error instanceof ApiClientError && error.code === 'hold_expired') {
        setHoldExpiredByServer(true)
      }

      setPaymentError(getApiErrorMessage(error))
    } finally {
      completingPaymentRef.current = false
      setIsCompletingPayment(null)
    }
  }

  function handleRetryConfirmation() {
    if (hold) {
      void loadFinalBooking(hold.holdId)
    }
  }

  function clearActiveBooking() {
    setHold(null)
    setHoldLane(null)
    setCheckout(null)
    setPaymentResult(null)
    setFinalBooking(null)
    setCheckoutError(null)
    setPaymentError(null)
    setHoldExpiredByServer(false)
    setConfirmationError(null)
    setSelectedStart(null)
    setSelectedLaneId(null)
    setErrors(createEmptyErrors())
  }

  function handleReturnToAvailability() {
    clearActiveBooking()
    setAvailabilityReloadKey((current) => current + 1)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  function handleBookAnother() {
    clearActiveBooking()
    setSelectedDate(getInitialBookingDate(venue))
    setDetails(createInitialDetails(venue))
    setAvailabilityReloadKey((current) => current + 1)
    window.scrollTo({ top: 0, behavior: 'auto' })
  }

  if (finalBooking && paymentResult?.payment.status === 'succeeded') {
    return (
      <div className="booking-page" id="top">
        <VenueHeader venue={venue} onBookAnother={handleBookAnother} />
        <BookingConfirmation
          venue={venue}
          booking={finalBooking}
          payment={paymentResult.payment}
          onBookAnother={handleBookAnother}
        />
        <SiteFooter venue={venue} />
      </div>
    )
  }

  if (hold && holdLane) {
    return (
      <div className="booking-page" id="top">
        <VenueHeader venue={venue} hideNav />
        <BookingCheckout
          venue={venue}
          hold={hold}
          lane={holdLane}
          customer={customer}
          partySize={details.partySize}
          shoeSelections={shoeSelections}
          checkout={checkout}
          paymentResult={paymentResult}
          isCheckingOut={isCheckingOut}
          isCompletingPayment={isCompletingPayment}
          checkoutError={checkoutError}
          paymentError={paymentError}
          holdExpiredByServer={holdExpiredByServer}
          isConfirmingBooking={isConfirmingBooking}
          confirmationError={confirmationError}
          onCheckout={() => void handleCheckout()}
          onSimulatePayment={(outcome) => void handleSimulatePayment(outcome)}
          onRetryConfirmation={handleRetryConfirmation}
          onReturnToAvailability={handleReturnToAvailability}
        />
        <SiteFooter venue={venue} />
      </div>
    )
  }

  return (
    <div className="booking-page" id="top">
      <VenueHeader venue={venue} />

      <main className="booking-main">
        <VenueHero venue={venue} />

        <form
          id="booking"
          className="booking-layout"
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
        >
          <div className="booking-column">
            <DateSelector
              venue={venue}
              selectedDate={selectedDate}
              onSelect={handleDateSelect}
            />

            <TimeSlotSelector
              venue={venue}
              options={timeOptions}
              selectedMinutes={selectedStart?.minutesFromMidnight ?? null}
              onSelect={handleTimeSelect}
              loading={availabilityLoading}
              loadError={availabilityError ?? undefined}
              onRetry={handleAvailabilityRetry}
              error={errors.time}
            />

            <LaneSelector
              venue={venue}
              options={laneOptions}
              selectedLaneId={selectedLaneId}
              timeSelected={Boolean(selectedStart)}
              onSelect={handleLaneSelect}
              error={errors.lane}
            />

            <BookingDetails
              venue={venue}
              values={details}
              errors={errors}
              onChange={handleDetailsChange}
            />
          </div>

          <BookingSummary
            venue={venue}
            date={selectedDate}
            start={selectedStart}
            lane={selectedLane}
            partySize={details.partySize}
            shoeRental={details.shoeRental}
            shoeSelections={shoeSelections}
            price={price}
            isSubmitting={isSubmittingHold}
            error={errors.form}
          />
        </form>
      </main>

      <SiteFooter venue={venue} />
    </div>
  )
}
