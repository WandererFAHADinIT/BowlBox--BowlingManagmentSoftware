import {
  demoVenue,
  type CheckoutResponse,
  type PaymentCompletionResponse,
  type PaymentDetails,
  type WalkInOnlinePayment,
} from '@bowlbox/shared'
import {
  fireEvent,
  render,
  screen,
} from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'

import type * as ApiClient from '../api/client.ts'
import { ApiClientError } from '../api/client.ts'
import { WalkInPaymentPage } from './WalkInPaymentPage.tsx'

const apiMocks = vi.hoisted(() => ({
  fetchWalkInPayment: vi.fn(),
  initiateWalkInCheckout: vi.fn(),
  completeWalkInSimulatedPayment: vi.fn(),
}))

vi.mock('../api/client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClient>()

  return {
    ...actual,
    ...apiMocks,
  }
})

const bookingId = '55555555-5555-4555-8555-555555555555'
const paymentId = '77777777-7777-4777-8777-777777777777'
const createdAt = '2026-11-14T10:00:00.000Z'
const updatedAt = '2026-11-14T10:05:00.000Z'
const paidAt = '2026-11-14T10:06:00.000Z'

const booking: WalkInOnlinePayment = {
  status: 'confirmed',
  venueId: demoVenue.id,
  venueName: demoVenue.name,
  timezone: demoVenue.timezone,
  lane: demoVenue.lanes[0],
  customer: {
    firstName: 'Ayesha',
    lastName: 'Khan',
  },
  startTime: '2026-11-15T10:00:00+05:00',
  endTime: '2026-11-15T10:30:00+05:00',
  cleanupEndTime: '2026-11-15T10:35:00+05:00',
  partySize: 2,
  shoeSelections: [],
  priceBreakdown: {
    currency: demoVenue.currency,
    lineItems: [],
    laneTotalMinor: demoVenue.pricing.lanePerSessionMinor,
    shoesTotalMinor: 0,
    totalMinor: demoVenue.pricing.lanePerSessionMinor,
  },
  holdExpiresAt: null,
  createdAt,
  paymentState: 'unpaid',
  payment: null,
}

const pendingPayment: PaymentDetails = {
  paymentId,
  bookingId,
  status: 'pending',
  amountMinor: booking.priceBreakdown.totalMinor,
  currency: booking.priceBreakdown.currency,
  provider: 'simulated',
  failureReason: null,
  createdAt,
  updatedAt,
  paidAt: null,
}

const checkoutResponse: CheckoutResponse = {
  bookingStatus: 'confirmed',
  payment: pendingPayment,
  nextAction: {
    type: 'simulate_payment',
    paymentId,
  },
}

const succeededPayment: PaymentDetails = {
  ...pendingPayment,
  status: 'succeeded',
  paidAt,
}

const completionResponse: PaymentCompletionResponse = {
  bookingStatus: 'confirmed',
  payment: succeededPayment,
}

const failedCompletion: PaymentCompletionResponse = {
  bookingStatus: 'confirmed',
  payment: {
    ...pendingPayment,
    status: 'failed',
    failureReason: 'simulated_failure',
  },
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={['/pay/test-token']}>
      <Routes>
        <Route path="/pay/:token" element={<WalkInPaymentPage />} />
      </Routes>
    </MemoryRouter>,
  )
}

describe('WalkInPaymentPage', () => {
  beforeEach(() => {
    apiMocks.fetchWalkInPayment.mockReset()
    apiMocks.initiateWalkInCheckout.mockReset()
    apiMocks.completeWalkInSimulatedPayment.mockReset()
  })

  it('loads the walk-in, starts checkout, and completes payment', async () => {
    apiMocks.fetchWalkInPayment.mockResolvedValue(booking)
    apiMocks.initiateWalkInCheckout.mockResolvedValue(checkoutResponse)
    apiMocks.completeWalkInSimulatedPayment.mockResolvedValue(
      completionResponse,
    )

    renderPage()

    expect(
      await screen.findByRole('heading', {
        name: 'Complete payment, Ayesha.',
      }),
    ).toBeInTheDocument()
    expect(apiMocks.fetchWalkInPayment).toHaveBeenCalledWith(
      'test-token',
      expect.any(AbortSignal),
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Continue to payment' }),
    )

    expect(await screen.findByText('Awaiting payment')).toBeInTheDocument()
    expect(apiMocks.initiateWalkInCheckout).toHaveBeenCalledWith(
      'test-token',
    )

    fireEvent.click(
      screen.getByRole('button', { name: 'Complete demo payment' }),
    )

    expect(
      await screen.findByRole('heading', {
        name: 'Payment received, Ayesha.',
      }),
    ).toBeInTheDocument()
    expect(
      apiMocks.completeWalkInSimulatedPayment,
    ).toHaveBeenCalledWith('test-token', paymentId, 'succeed')
    expect(screen.getByText('Total paid')).toBeInTheDocument()
  })

  it('shows an unavailable message for an invalid link', async () => {
    apiMocks.fetchWalkInPayment.mockRejectedValue(
      new ApiClientError(
        'payment_access_denied',
        'This payment link is invalid or has expired.',
        403,
      ),
    )

    renderPage()

    expect(
      await screen.findByRole('heading', {
        name: 'Payment link unavailable',
      }),
    ).toBeInTheDocument()
    expect(
      screen.getByText('This payment link is invalid or has expired.'),
    ).toBeInTheDocument()
  })

  it('keeps the booking confirmed after failure and allows a retry', async () => {
    apiMocks.fetchWalkInPayment.mockResolvedValue(booking)
    apiMocks.initiateWalkInCheckout.mockResolvedValue(checkoutResponse)
    apiMocks.completeWalkInSimulatedPayment
      .mockResolvedValueOnce(failedCompletion)
      .mockResolvedValueOnce(completionResponse)

    renderPage()

    await screen.findByRole('heading', {
      name: 'Complete payment, Ayesha.',
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Continue to payment' }),
    )
    await screen.findByText('Awaiting payment')
    fireEvent.click(
      screen.getByRole('button', { name: 'Complete demo payment' }),
    )

    expect(
      await screen.findByText('Your booking is still confirmed. You can try again.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Payment failed')).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Try payment again' }),
    )

    expect(await screen.findByText('Awaiting payment')).toBeInTheDocument()
    expect(apiMocks.initiateWalkInCheckout).toHaveBeenCalledTimes(2)

    fireEvent.click(
      screen.getByRole('button', { name: 'Complete demo payment' }),
    )

    expect(
      await screen.findByRole('heading', {
        name: 'Payment received, Ayesha.',
      }),
    ).toBeInTheDocument()
    expect(
      apiMocks.completeWalkInSimulatedPayment,
    ).toHaveBeenCalledTimes(2)
  })

  it('resumes a pending payment without creating another checkout', async () => {
    apiMocks.fetchWalkInPayment.mockResolvedValue({
      ...booking,
      paymentState: 'pending',
      payment: pendingPayment,
    })
    apiMocks.completeWalkInSimulatedPayment.mockResolvedValue(
      completionResponse,
    )

    renderPage()

    await screen.findByRole('heading', {
      name: 'Complete payment, Ayesha.',
    })
    expect(
      screen.queryByRole('button', { name: 'Continue to payment' }),
    ).not.toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Complete demo payment' }),
    )

    await screen.findByRole('heading', {
      name: 'Payment received, Ayesha.',
    })
    expect(apiMocks.initiateWalkInCheckout).not.toHaveBeenCalled()
  })
})
