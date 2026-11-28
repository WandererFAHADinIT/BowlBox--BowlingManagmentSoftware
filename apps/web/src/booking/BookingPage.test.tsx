import {
  demoVenue,
  generateBookingStartTimes,
} from '@bowlbox/shared'
import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { BookingPage } from './BookingPage.tsx'
import { formatTimeLabel } from './format.ts'
import { createBookingApiMock } from '../test/bookingApiMock.ts'

const TEST_NOW = new Date('2026-11-14T02:00:00.000Z')
const TEST_DATE = '2026-11-14'
const TEST_START = generateBookingStartTimes(TEST_DATE, demoVenue).find(
  (start) => new Date(start.startTime).getTime() > TEST_NOW.getTime(),
)

if (!TEST_START) {
  throw new Error('The test fixture has no future booking start time.')
}

const TEST_LANE = demoVenue.lanes[0]
const TIME_LABEL = `${formatTimeLabel(TEST_START.minutesFromMidnight)} to ${formatTimeLabel(
  TEST_START.minutesFromMidnight + demoVenue.playDurationMinutes,
)}`

async function selectSession() {
  fireEvent.click(
    await screen.findByRole('button', {
      name: TIME_LABEL,
    }),
  )
  fireEvent.click(
    await screen.findByRole('button', {
      name: `${TEST_LANE.name}, Available`,
    }),
  )
}

function fillCustomerDetails() {
  fireEvent.change(screen.getByLabelText('First name'), {
    target: { value: 'Ayesha' },
  })
  fireEvent.change(screen.getByLabelText('Last name'), {
    target: { value: 'Khan' },
  })
  fireEvent.change(screen.getByLabelText('Email address'), {
    target: { value: 'ayesha@example.com' },
  })
  fireEvent.change(screen.getByLabelText('Phone number'), {
    target: { value: '03001234567' },
  })
}

async function reachPayment() {
  await selectSession()
  fillCustomerDetails()
  fireEvent.click(screen.getByRole('button', { name: 'Hold lane & continue' }))
  await screen.findByRole('heading', { name: 'Review your booking' })
  fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }))
  await screen.findByRole('heading', { name: 'Complete your payment' })
}

describe('BookingPage', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(TEST_NOW)
  })

  it('runs the live availability, hold, checkout, and payment flow', async () => {
    const api = createBookingApiMock(TEST_NOW)

    render(<BookingPage />)

    await screen.findByRole('heading', { name: 'Your lane is waiting.' })
    await selectSession()

    fireEvent.click(screen.getByLabelText(/Rent bowling shoes/))
    fireEvent.change(screen.getByLabelText('Bowler 1'), { target: { value: '8' } })
    fireEvent.change(screen.getByLabelText('Bowler 2'), { target: { value: '8' } })
    fillCustomerDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Hold lane & continue' }))

    await screen.findByRole('heading', { name: 'Review your booking' })

    expect(api.calls.holds).toBe(1)
    expect(api.holdRequests[0]).toMatchObject({
      venueId: demoVenue.id,
      laneId: TEST_LANE.id,
      date: TEST_DATE,
      startTime: TEST_START.startTime,
      partySize: 2,
      customer: {
        firstName: 'Ayesha',
        lastName: 'Khan',
        email: 'ayesha@example.com',
        phone: '03001234567',
      },
      shoeSelections: [{ size: '8', quantity: 2 }],
    })
    expect(screen.queryByText('Booking confirmed')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }))

    await screen.findByRole('heading', { name: 'Complete your payment' })
    expect(api.calls.checkouts).toBe(1)
    expect(screen.queryByText('Booking confirmed')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Complete demo payment' }))

    await screen.findByRole('heading', { name: "You're all set, Ayesha." })
    expect(api.calls.simulations).toBe(1)
    expect(api.calls.bookings).toBe(1)
    expect(screen.getByText('11111111-1111-4111-8111-111111111111')).toBeInTheDocument()
    expect(screen.getByText(/Payment succeeded for/)).toBeInTheDocument()
  })

  it('shows availability failures and retries the request', async () => {
    const api = createBookingApiMock(TEST_NOW)
    api.state.failAvailability = true

    render(<BookingPage />)

    await screen.findByText('Live availability is temporarily unavailable.')
    expect(api.calls.availability).toBe(1)

    api.state.failAvailability = false
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }))

    await screen.findByRole('button', { name: TIME_LABEL })
    expect(api.calls.availability).toBe(2)
  })

  it('blocks duplicate hold submissions while the first request is pending', async () => {
    const api = createBookingApiMock(TEST_NOW)
    let releaseHold: (() => void) | undefined

    api.state.holdGate = new Promise<void>((resolve) => {
      releaseHold = resolve
    })

    render(<BookingPage />)

    await screen.findByRole('heading', { name: 'Your lane is waiting.' })
    await selectSession()
    fillCustomerDetails()

    const form = screen
      .getByRole('button', { name: 'Hold lane & continue' })
      .closest('form')

    if (!form) {
      throw new Error('The booking form was not found.')
    }

    fireEvent.submit(form)
    fireEvent.submit(form)

    expect(api.calls.holds).toBe(1)

    releaseHold?.()
    await screen.findByRole('heading', { name: 'Review your booking' })
  })

  it('shows an expired hold and prevents checkout', async () => {
    createBookingApiMock(TEST_NOW, {
      holdExpiresAt: new Date(TEST_NOW.getTime() - 1000).toISOString(),
    })

    render(<BookingPage />)

    await screen.findByRole('heading', { name: 'Your lane is waiting.' })
    await selectSession()
    fillCustomerDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Hold lane & continue' }))

    await screen.findByText('This hold has expired.')
    expect(
      screen.queryByRole('button', { name: 'Continue to payment' }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: 'Return to availability' }),
    ).toBeInTheDocument()
  })

  it('surfaces a server-side hold expiry during checkout', async () => {
    const api = createBookingApiMock(TEST_NOW, {
      checkoutError: {
        status: 409,
        code: 'hold_expired',
        message: 'The booking hold has expired.',
      },
    })

    render(<BookingPage />)

    await screen.findByRole('heading', { name: 'Your lane is waiting.' })
    await selectSession()
    fillCustomerDetails()

    fireEvent.click(screen.getByRole('button', { name: 'Hold lane & continue' }))
    await screen.findByRole('heading', { name: 'Review your booking' })
    fireEvent.click(screen.getByRole('button', { name: 'Continue to payment' }))

    await screen.findByText('This hold has expired.')
    expect(api.calls.checkouts).toBe(1)
    expect(
      screen.queryByRole('button', { name: 'Complete demo payment' }),
    ).not.toBeInTheDocument()
  })

  it('shows a failed payment without confirming the booking', async () => {
    createBookingApiMock(TEST_NOW)

    render(<BookingPage />)

    await screen.findByRole('heading', { name: 'Your lane is waiting.' })
    await reachPayment()

    fireEvent.click(screen.getByRole('button', { name: 'Simulate failed payment' }))

    await screen.findByText('Payment failed.')
    expect(screen.getByRole('button', { name: 'Try payment again' })).toBeInTheDocument()
    expect(screen.queryByText('Booking confirmed')).not.toBeInTheDocument()
  })
})
