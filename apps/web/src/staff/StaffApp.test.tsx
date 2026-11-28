import {
  demoVenue,
  rolePermissions,
  type AvailabilityResponse,
  type CashPaymentResponse,
  type StaffLaneBlock,
  type StaffLaneListResponse,
  type StaffSessionResponse,
  type StaffUser,
  type StaffWalkInBooking,
  type StaffWalkInBookingListResponse,
} from '@bowlbox/shared'
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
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
import { StaffApp } from './StaffApp.tsx'
import { StaffAuthProvider } from './StaffAuthProvider.tsx'

const apiMocks = vi.hoisted(() => ({
  fetchStaffSession: vi.fn(),
  loginStaff: vi.fn(),
  logoutStaff: vi.fn(),
  fetchStaffUsers: vi.fn(),
  createStaffUser: vi.fn(),
  updateStaffUser: vi.fn(),
  fetchStaffLanes: vi.fn(),
  createLaneBlock: vi.fn(),
  endLaneBlock: vi.fn(),
  updateLaneStatus: vi.fn(),
  fetchVenue: vi.fn(),
  fetchAvailability: vi.fn(),
  createWalkInBooking: vi.fn(),
  fetchStaffWalkInBookings: vi.fn(),
  collectCashPayment: vi.fn(),
  cancelPendingWalkInPayment: vi.fn(),
}))

vi.mock('../api/client.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof ApiClient>()

  return {
    ...actual,
    ...apiMocks,
  }
})

const managerUser: StaffUser = {
  id: '11111111-1111-4111-8111-111111111111',
  venueId: '22222222-2222-4222-8222-222222222222',
  email: 'manager@example.com',
  displayName: 'Duty Manager',
  role: 'manager',
  active: true,
  lastLoginAt: null,
  createdAt: '2026-11-14T10:00:00.000Z',
  updatedAt: '2026-11-14T10:00:00.000Z',
}

const staffUser: StaffUser = {
  ...managerUser,
  id: '33333333-3333-4333-8333-333333333333',
  email: 'staff@example.com',
  displayName: 'Lane Staff',
  role: 'staff',
}

const activeBlock: StaffLaneBlock = {
  id: '44444444-4444-4444-8444-444444444444',
  venueId: managerUser.venueId,
  laneId: 'lane-2',
  reason: 'cleaning',
  startAt: '2026-11-14T10:00:00.000Z',
  endAt: '2026-11-14T10:30:00.000Z',
  note: 'Post-match cleanup',
  createdByStaffId: managerUser.id,
  createdByDisplayName: managerUser.displayName,
  createdAt: '2026-11-14T09:55:00.000Z',
  endedByStaffId: null,
  endedByDisplayName: null,
  endedAt: null,
}

const laneList: StaffLaneListResponse = {
  lanes: [
    {
      id: 'lane-1',
      number: 1,
      name: 'Lane 1',
      status: 'active',
      effectiveState: 'available',
      activeBlock: null,
      upcomingBlocks: [],
    },
    {
      id: 'lane-2',
      number: 2,
      name: 'Lane 2',
      status: 'active',
      effectiveState: 'cleaning',
      activeBlock,
      upcomingBlocks: [],
    },
    {
      id: 'lane-3',
      number: 3,
      name: 'Lane 3',
      status: 'maintenance',
      effectiveState: 'maintenance',
      activeBlock: null,
      upcomingBlocks: [],
    },
    {
      id: 'lane-4',
      number: 4,
      name: 'Lane 4',
      status: 'active',
      effectiveState: 'occupied',
      activeBlock: null,
      upcomingBlocks: [],
    },
  ],
}

const walkInAvailability: AvailabilityResponse = {
  venueId: demoVenue.id,
  date: '2026-11-15',
  timezone: demoVenue.timezone,
  slots: [
    {
      laneId: 'lane-1',
      startTime: '2026-11-15T10:00:00+05:00',
      endTime: '2026-11-15T10:30:00+05:00',
      cleanupEndTime: '2026-11-15T10:35:00+05:00',
      available: true,
      priceMinor: demoVenue.pricing.lanePerSessionMinor,
    },
    {
      laneId: 'lane-1',
      startTime: '2026-11-15T10:35:00+05:00',
      endTime: '2026-11-15T11:05:00+05:00',
      cleanupEndTime: '2026-11-15T11:10:00+05:00',
      available: false,
      priceMinor: demoVenue.pricing.lanePerSessionMinor,
    },
  ],
}

const walkInBooking: StaffWalkInBooking = {
  bookingId: '55555555-5555-4555-8555-555555555555',
  status: 'confirmed',
  venueId: demoVenue.id,
  venueName: demoVenue.name,
  timezone: demoVenue.timezone,
  lane: demoVenue.lanes[0],
  customer: {
    firstName: 'Scheduled',
    lastName: 'Guest',
    email: null,
    phone: null,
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
  createdAt: '2026-11-14T10:00:00.000Z',
  source: 'walk_in',
  startMode: 'scheduled',
  createdByStaffId: managerUser.id,
  staffNote: null,
  paymentState: 'unpaid',
  payment: null,
  onlinePaymentToken: 'test-walk-in-payment-token',
}

const paidWalkInBooking: StaffWalkInBooking = {
  ...walkInBooking,
  bookingId: '66666666-6666-4666-8666-666666666666',
  customer: {
    firstName: 'Cash',
    lastName: 'Guest',
    email: null,
    phone: null,
  },
  paymentState: 'paid',
  payment: {
    paymentId: '77777777-7777-4777-8777-777777777777',
    bookingId: '66666666-6666-4666-8666-666666666666',
    status: 'succeeded',
    amountMinor: demoVenue.pricing.lanePerSessionMinor,
    currency: demoVenue.currency,
    provider: 'cash',
    failureReason: null,
    createdAt: '2026-11-14T10:05:00.000Z',
    updatedAt: '2026-11-14T10:05:00.000Z',
    paidAt: '2026-11-14T10:05:00.000Z',
  },
}

const pendingWalkInBooking: StaffWalkInBooking = {
  ...walkInBooking,
  bookingId: '99999999-9999-4999-8999-999999999999',
  customer: {
    firstName: 'Pending',
    lastName: 'Guest',
    email: null,
    phone: null,
  },
  paymentState: 'pending',
  payment: {
    paymentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    bookingId: '99999999-9999-4999-8999-999999999999',
    status: 'pending',
    amountMinor: demoVenue.pricing.lanePerSessionMinor,
    currency: demoVenue.currency,
    provider: 'simulated',
    failureReason: null,
    createdAt: '2026-11-14T10:06:00.000Z',
    updatedAt: '2026-11-14T10:06:00.000Z',
    paidAt: null,
  },
}

const walkInBookingList: StaffWalkInBookingListResponse = {
  bookings: [walkInBooking, paidWalkInBooking, pendingWalkInBooking],
}

const cashPaymentResponse: CashPaymentResponse = {
  bookingId: walkInBooking.bookingId,
  bookingStatus: 'confirmed',
  payment: {
    paymentId: '88888888-8888-4888-8888-888888888888',
    bookingId: walkInBooking.bookingId,
    status: 'succeeded',
    amountMinor: walkInBooking.priceBreakdown.totalMinor,
    currency: walkInBooking.priceBreakdown.currency,
    provider: 'cash',
    failureReason: null,
    createdAt: '2026-11-14T10:10:00.000Z',
    updatedAt: '2026-11-14T10:10:00.000Z',
    paidAt: '2026-11-14T10:10:00.000Z',
  },
}

function sessionFor(user: StaffUser): StaffSessionResponse {
  return {
    user,
    permissions: [...rolePermissions[user.role]],
    expiresAt: '2026-11-14T22:00:00.000Z',
  }
}

function renderStaff(path = '/staff') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/staff/*"
          element={
            <StaffAuthProvider>
              <StaffApp />
            </StaffAuthProvider>
          }
        />
      </Routes>
    </MemoryRouter>,
  )
}

describe('staff authentication UI', () => {
  beforeEach(() => {
    apiMocks.fetchStaffSession.mockReset()
    apiMocks.loginStaff.mockReset()
    apiMocks.logoutStaff.mockReset()
    apiMocks.fetchStaffUsers.mockReset()
    apiMocks.createStaffUser.mockReset()
    apiMocks.updateStaffUser.mockReset()
    apiMocks.fetchStaffLanes.mockReset()
    apiMocks.createLaneBlock.mockReset()
    apiMocks.endLaneBlock.mockReset()
    apiMocks.updateLaneStatus.mockReset()
    apiMocks.fetchVenue.mockReset()
    apiMocks.fetchAvailability.mockReset()
    apiMocks.createWalkInBooking.mockReset()
    apiMocks.fetchStaffWalkInBookings.mockReset()
    apiMocks.collectCashPayment.mockReset()
    apiMocks.cancelPendingWalkInPayment.mockReset()

    apiMocks.fetchStaffSession.mockRejectedValue(
      new ApiClientError(
        'authentication_required',
        'Sign in to continue.',
        401,
      ),
    )
    apiMocks.fetchStaffUsers.mockResolvedValue({
      users: [managerUser],
    })
    apiMocks.fetchStaffLanes.mockResolvedValue(laneList)
    apiMocks.createLaneBlock.mockResolvedValue(activeBlock)
    apiMocks.endLaneBlock.mockResolvedValue({
      ...activeBlock,
      endedAt: '2026-11-14T10:10:00.000Z',
      endedByStaffId: managerUser.id,
      endedByDisplayName: managerUser.displayName,
    })
    apiMocks.updateLaneStatus.mockResolvedValue(laneList.lanes[0])
    apiMocks.fetchVenue.mockResolvedValue(demoVenue)
    apiMocks.fetchAvailability.mockResolvedValue(walkInAvailability)
    apiMocks.createWalkInBooking.mockResolvedValue(walkInBooking)
    apiMocks.fetchStaffWalkInBookings.mockResolvedValue(walkInBookingList)
    apiMocks.collectCashPayment.mockResolvedValue(cashPaymentResponse)
  })

  it('redirects anonymous visitors to the staff login page', async () => {
    renderStaff()

    expect(
      await screen.findByRole('heading', {
        name: 'Sign in to the venue desk.',
      }),
    ).toBeInTheDocument()
  })

  it('signs in and opens the staff dashboard', async () => {
    apiMocks.loginStaff.mockResolvedValue(sessionFor(managerUser))

    renderStaff()

    await screen.findByRole('heading', {
      name: 'Sign in to the venue desk.',
    })

    fireEvent.change(screen.getByLabelText('Email address'), {
      target: { value: managerUser.email },
    })
    fireEvent.change(screen.getByLabelText('Password'), {
      target: { value: 'correct horse battery' },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))

    expect(
      await screen.findByRole('heading', {
        name: 'Welcome back, Duty Manager.',
      }),
    ).toBeInTheDocument()
    expect(apiMocks.loginStaff).toHaveBeenCalledWith({
      email: managerUser.email,
      password: 'correct horse battery',
    })
    expect(screen.getByText('Manage team')).toBeInTheDocument()
    expect(screen.getByText('View audit log')).toBeInTheDocument()
  })

  it('renders the manager team page from an existing session', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))

    renderStaff('/staff/users')

    expect(
      await screen.findByRole('heading', { name: 'Staff access' }),
    ).toBeInTheDocument()
    expect(await screen.findByText('manager@example.com')).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Create staff account' }),
    ).toBeInTheDocument()
  })

  it('blocks a staff member from the manager-only team page', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(staffUser))

    renderStaff('/staff/users')

    expect(
      await screen.findByRole('heading', {
        name: 'Your role cannot open this page.',
      }),
    ).toBeInTheDocument()
    expect(apiMocks.fetchStaffUsers).not.toHaveBeenCalled()
  })

  it('clears the session and returns to login on sign out', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))
    apiMocks.logoutStaff.mockResolvedValue(undefined)

    renderStaff()

    await screen.findByRole('heading', {
      name: 'Welcome back, Duty Manager.',
    })
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }))

    expect(
      await screen.findByRole('heading', {
        name: 'Sign in to the venue desk.',
      }),
    ).toBeInTheDocument()
    expect(apiMocks.logoutStaff).toHaveBeenCalledTimes(1)
  })

  it('shows lane states and schedules a block for managers', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))

    renderStaff('/staff/lanes')

    expect(
      await screen.findByRole('heading', { name: 'Lane operations' }),
    ).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Lane 1' })).toBeInTheDocument()
    expect(
      screen.getByRole('heading', { name: 'Schedule a lane block' }),
    ).toBeInTheDocument()
    expect(screen.getByText('Post-match cleanup')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Lane'), {
      target: { value: 'lane-2' },
    })
    fireEvent.change(screen.getByLabelText('Reason'), {
      target: { value: 'maintenance' },
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Schedule block' }),
    )

    await waitFor(() => {
      expect(apiMocks.createLaneBlock).toHaveBeenCalledTimes(1)
    })

    expect(apiMocks.createLaneBlock).toHaveBeenCalledWith(
      'lane-2',
      expect.objectContaining({
        reason: 'maintenance',
        note: null,
      }),
    )
  })

  it('lets managers end an active lane block', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))

    renderStaff('/staff/lanes')

    fireEvent.click(
      await screen.findByRole('button', { name: 'End block' }),
    )

    await waitFor(() => {
      expect(apiMocks.endLaneBlock).toHaveBeenCalledWith(
        'lane-2',
        activeBlock.id,
      )
    })
  })

  it('keeps lane management controls read-only for non-managers', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(staffUser))

    renderStaff('/staff/lanes')

    expect(
      await screen.findByRole('heading', { name: 'Lane operations' }),
    ).toBeInTheDocument()
    expect(await screen.findByRole('heading', { name: 'Lane 1' })).toBeInTheDocument()
    expect(
      screen.queryByRole('heading', { name: 'Schedule a lane block' }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: 'End block' }),
    ).not.toBeInTheDocument()
  })

  it('creates a scheduled walk-in booking for managers', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))

    renderStaff('/staff/walk-ins')

    expect(
      await screen.findByRole('heading', { name: 'Walk-in booking' }),
    ).toBeInTheDocument()
    expect(await screen.findByText('Lane 1')).toBeInTheDocument()

    await waitFor(() => {
      expect(apiMocks.fetchAvailability).toHaveBeenCalled()
    })
    await screen.findByRole('option', { name: /10:00/ })

    fireEvent.change(screen.getByLabelText('Start time'), {
      target: { value: '2026-11-15T10:00:00+05:00' },
    })
    fireEvent.change(screen.getByLabelText('First name'), {
      target: { value: 'Scheduled' },
    })
    fireEvent.change(screen.getByLabelText('Last name'), {
      target: { value: 'Guest' },
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Create walk-in' }),
    )

    await waitFor(() => {
      expect(apiMocks.createWalkInBooking).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'scheduled',
          laneId: 'lane-1',
          startTime: '2026-11-15T10:00:00+05:00',
          customer: {
            firstName: 'Scheduled',
            lastName: 'Guest',
          },
          partySize: 2,
          shoeSelections: [],
        }),
      )
    })

    expect(
      await screen.findByRole('heading', { name: walkInBooking.bookingId }),
    ).toBeInTheDocument()
    expect(
      screen.getByText(`Walk-in booking ${walkInBooking.bookingId} is confirmed.`),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Open customer payment page' }),
    ).toHaveAttribute(
      'href',
      `/pay/${walkInBooking.onlinePaymentToken}`,
    )
  })

  it('creates an immediate walk-in without a scheduled slot', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))

    renderStaff('/staff/walk-ins')

    await screen.findByRole('heading', { name: 'Walk-in booking' })
    fireEvent.change(screen.getByLabelText('Start mode'), {
      target: { value: 'immediate' },
    })
    fireEvent.change(screen.getByLabelText('First name'), {
      target: { value: 'Now' },
    })
    fireEvent.change(screen.getByLabelText('Last name'), {
      target: { value: 'Bowler' },
    })
    fireEvent.click(
      screen.getByRole('button', { name: 'Create walk-in' }),
    )

    await waitFor(() => {
      expect(apiMocks.createWalkInBooking).toHaveBeenCalledWith(
        expect.objectContaining({
          mode: 'immediate',
          laneId: 'lane-1',
          customer: {
            firstName: 'Now',
            lastName: 'Bowler',
          },
        }),
      )
    })
    expect(apiMocks.createWalkInBooking).toHaveBeenCalledWith(
      expect.not.objectContaining({
        date: expect.anything(),
        startTime: expect.anything(),
      }),
    )
  })

  it('hides walk-in booking from staff without bookings.manage', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(staffUser))

    renderStaff('/staff/walk-ins')

    expect(
      await screen.findByRole('heading', {
        name: 'Your role cannot open this page.',
      }),
    ).toBeInTheDocument()
    expect(apiMocks.fetchVenue).not.toHaveBeenCalled()
    expect(
      screen.queryByRole('link', { name: 'Walk-ins' }),
    ).not.toBeInTheDocument()
  })

  it('shows walk-in payment status and records cash collection', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))

    renderStaff('/staff/cash')

    expect(
      await screen.findByRole('heading', { name: 'Cash collection' }),
    ).toBeInTheDocument()
    expect(await screen.findByText('Scheduled Guest')).toBeInTheDocument()
    expect(screen.getByText('Cash Guest')).toBeInTheDocument()
    expect(screen.getByText('Paid')).toBeInTheDocument()
    expect(screen.getByText('Unpaid')).toBeInTheDocument()

    const unpaidRow = screen.getByText('Scheduled Guest').closest('tr')
    expect(unpaidRow).not.toBeNull()

    if (!unpaidRow) {
      throw new Error('The unpaid booking row was not rendered.')
    }

    expect(
      within(unpaidRow).getByRole('link', {
        name: 'Customer payment page',
      }),
    ).toHaveAttribute(
      'href',
      `/pay/${walkInBooking.onlinePaymentToken}`,
    )

    fireEvent.click(screen.getByRole('button', { name: 'Collect cash' }))

    expect(
      screen.getByRole('heading', { name: 'Confirm cash received' }),
    ).toBeInTheDocument()

    fireEvent.click(
      screen.getByRole('button', { name: 'Confirm cash received' }),
    )

    await waitFor(() => {
      expect(apiMocks.collectCashPayment).toHaveBeenCalledWith(
        walkInBooking.bookingId,
      )
    })

    expect(
      await screen.findByText(/Recorded .* cash from Scheduled Guest\./),
    ).toBeInTheDocument()
  })

  it('shows pending payments without enabling cash collection', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))

    renderStaff('/staff/cash')

    const pendingCustomer = await screen.findByText('Pending Guest')
    const pendingRow = pendingCustomer.closest('tr')

    expect(pendingRow).not.toBeNull()

    if (!pendingRow) {
      throw new Error('The pending booking row was not rendered.')
    }

    expect(within(pendingRow).getByText('Pending')).toBeInTheDocument()
    expect(
      within(pendingRow).queryByRole('button', { name: 'Collect cash' }),
    ).not.toBeInTheDocument()
    expect(
      within(pendingRow).getByRole('link', {
        name: 'Customer payment page',
      }),
    ).toHaveAttribute(
      'href',
      `/pay/${pendingWalkInBooking.onlinePaymentToken}`,
    )
  })

  it('allows cancelling a pending online payment to free up cash collection', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(managerUser))
    apiMocks.cancelPendingWalkInPayment.mockResolvedValue({
      bookingId: pendingWalkInBooking.bookingId,
      bookingStatus: pendingWalkInBooking.status,
      payment: {
        paymentId: 'pending-payment-id',
        bookingId: pendingWalkInBooking.bookingId,
        status: 'cancelled',
        amountMinor: 5000,
        currency: 'USD',
        provider: 'simulated',
        failureReason: 'staff_cancelled',
        createdAt: '2026-11-14T10:00:00.000Z',
        updatedAt: '2026-11-14T10:05:00.000Z',
        paidAt: null,
      },
    })

    renderStaff('/staff/cash')

    const pendingCustomer = await screen.findByText('Pending Guest')
    const pendingRow = pendingCustomer.closest('tr')
    expect(pendingRow).not.toBeNull()
    if (!pendingRow) throw new Error('Missing pending row')

    const cancelBtn = within(pendingRow).getByRole('button', {
      name: 'Cancel online payment',
    })
    expect(cancelBtn).toBeInTheDocument()

    fireEvent.click(cancelBtn)

    await waitFor(() => {
      expect(apiMocks.cancelPendingWalkInPayment).toHaveBeenCalledWith(
        pendingWalkInBooking.bookingId,
      )
    })

    expect(
      await screen.findByText(
        /Cancelled pending online payment for Pending Guest\. Cash can now be collected\./,
      ),
    ).toBeInTheDocument()
  })

  it('hides cash collection from staff without payments.cash', async () => {
    apiMocks.fetchStaffSession.mockResolvedValue(sessionFor(staffUser))

    renderStaff('/staff/cash')

    expect(
      await screen.findByRole('heading', {
        name: 'Your role cannot open this page.',
      }),
    ).toBeInTheDocument()
    expect(apiMocks.fetchStaffWalkInBookings).not.toHaveBeenCalled()
    expect(
      screen.queryByRole('link', { name: 'Cash' }),
    ).not.toBeInTheDocument()
  })
})

