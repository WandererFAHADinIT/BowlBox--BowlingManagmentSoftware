import {
  demoVenue,
  rolePermissions,
  type StaffBooking,
  type StaffBookingListResponse,
  type StaffSessionResponse,
  type StaffUser,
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
import { StaffApp } from './StaffApp.tsx'
import { StaffAuthProvider } from './StaffAuthProvider.tsx'

const apiMocks = vi.hoisted(() => ({
  fetchStaffSession: vi.fn(),
  fetchStaffBookings: vi.fn(),
  checkInStaffBooking: vi.fn(),
  startStaffBookingSession: vi.fn(),
  completeStaffBookingSession: vi.fn(),
  cancelStaffBooking: vi.fn(),
  markStaffBookingNoShow: vi.fn(),
  issueStaffBookingShoes: vi.fn(),
  returnStaffBookingShoes: vi.fn(),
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
  id: '33333333-3333-4333-8333-333333333333',
  venueId: '22222222-2222-4222-8222-222222222222',
  email: 'staff@example.com',
  displayName: 'Floor Staff',
  role: 'staff',
  active: true,
  lastLoginAt: null,
  createdAt: '2026-11-14T10:00:00.000Z',
  updatedAt: '2026-11-14T10:00:00.000Z',
}

const mockBookings: StaffBooking[] = [
  {
    bookingId: 'booking-1',
    status: 'confirmed',
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    timezone: demoVenue.timezone,
    lane: demoVenue.lanes[0],
    customer: {
      firstName: 'Alice',
      lastName: 'Smith',
      email: 'alice@example.com',
      phone: '+15551234567',
    },
    startTime: '2026-11-15T10:00:00+05:00',
    endTime: '2026-11-15T10:30:00+05:00',
    cleanupEndTime: '2026-11-15T10:35:00+05:00',
    partySize: 2,
    shoeSelections: [{ size: 'US 9', quantity: 1 }],
    priceBreakdown: {
      currency: demoVenue.currency,
      lineItems: [],
      laneTotalMinor: 5000,
      shoesTotalMinor: 500,
      totalMinor: 5500,
    },
    holdExpiresAt: null,
    createdAt: '2026-11-14T10:00:00.000Z',
    source: 'online',
    startMode: 'scheduled',
    createdByStaffId: null,
    staffNote: null,
    actualStartAt: null,
    actualEndAt: null,
    paymentState: 'paid',
    payment: null,
    shoeState: 'reserved',
    actions: {
      canCheckIn: true,
      canStart: false,
      canComplete: false,
      canCancel: true,
      canMarkNoShow: false,
      canIssueShoes: true,
      canReturnShoes: false,
    },
  },
  {
    bookingId: 'booking-2',
    status: 'checked_in',
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    timezone: demoVenue.timezone,
    lane: demoVenue.lanes[1],
    customer: {
      firstName: 'Bob',
      lastName: 'Jones',
      email: 'bob@example.com',
      phone: null,
    },
    startTime: '2026-11-15T10:00:00+05:00',
    endTime: '2026-11-15T10:30:00+05:00',
    cleanupEndTime: '2026-11-15T10:35:00+05:00',
    partySize: 4,
    shoeSelections: [{ size: 'US 10', quantity: 2 }],
    priceBreakdown: {
      currency: demoVenue.currency,
      lineItems: [],
      laneTotalMinor: 5000,
      shoesTotalMinor: 1000,
      totalMinor: 6000,
    },
    holdExpiresAt: null,
    createdAt: '2026-11-14T10:00:00.000Z',
    source: 'online',
    startMode: 'scheduled',
    createdByStaffId: null,
    staffNote: null,
    actualStartAt: null,
    actualEndAt: null,
    paymentState: 'paid',
    payment: null,
    shoeState: 'checked_out',
    actions: {
      canCheckIn: false,
      canStart: true,
      canComplete: false,
      canCancel: true,
      canMarkNoShow: false,
      canIssueShoes: false,
      canReturnShoes: true,
    },
  },
  {
    bookingId: 'booking-3',
    status: 'in_progress',
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    timezone: demoVenue.timezone,
    lane: demoVenue.lanes[2],
    customer: {
      firstName: 'Charlie',
      lastName: 'Brown',
      email: 'charlie@example.com',
      phone: null,
    },
    startTime: '2026-11-15T09:30:00+05:00',
    endTime: '2026-11-15T10:00:00+05:00',
    cleanupEndTime: '2026-11-15T10:05:00+05:00',
    partySize: 3,
    shoeSelections: [],
    priceBreakdown: {
      currency: demoVenue.currency,
      lineItems: [],
      laneTotalMinor: 5000,
      shoesTotalMinor: 0,
      totalMinor: 5000,
    },
    holdExpiresAt: null,
    createdAt: '2026-11-14T09:00:00.000Z',
    source: 'online',
    startMode: 'scheduled',
    createdByStaffId: null,
    staffNote: null,
    actualStartAt: '2026-11-15T09:32:00+05:00',
    actualEndAt: null,
    paymentState: 'paid',
    payment: null,
    shoeState: 'none',
    actions: {
      canCheckIn: false,
      canStart: false,
      canComplete: true,
      canCancel: false,
      canMarkNoShow: false,
      canIssueShoes: false,
      canReturnShoes: false,
    },
  },
  {
    bookingId: 'booking-4',
    status: 'confirmed',
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    timezone: demoVenue.timezone,
    lane: demoVenue.lanes[3],
    customer: {
      firstName: 'Late',
      lastName: 'Guest',
      email: 'late@example.com',
      phone: null,
    },
    startTime: '2026-11-15T09:00:00+05:00',
    endTime: '2026-11-15T09:30:00+05:00',
    cleanupEndTime: '2026-11-15T09:35:00+05:00',
    partySize: 1,
    shoeSelections: [],
    priceBreakdown: {
      currency: demoVenue.currency,
      lineItems: [],
      laneTotalMinor: 5000,
      shoesTotalMinor: 0,
      totalMinor: 5000,
    },
    holdExpiresAt: null,
    createdAt: '2026-11-14T08:00:00.000Z',
    source: 'online',
    startMode: 'scheduled',
    createdByStaffId: null,
    staffNote: null,
    actualStartAt: null,
    actualEndAt: null,
    paymentState: 'paid',
    payment: null,
    shoeState: 'none',
    actions: {
      canCheckIn: false,
      canStart: false,
      canComplete: false,
      canCancel: true,
      canMarkNoShow: true,
      canIssueShoes: false,
      canReturnShoes: false,
    },
  },
]

function renderStaffBookings(user: StaffUser = managerUser) {
  const session: StaffSessionResponse = {
    user,
    permissions: [...rolePermissions[user.role]],
    expiresAt: '2026-11-16T10:00:00.000Z',
  }
  apiMocks.fetchStaffSession.mockResolvedValue(session)

  return render(
    <MemoryRouter initialEntries={['/staff/bookings']}>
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

describe('StaffBookingsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.fetchStaffBookings.mockResolvedValue({
      bookings: mockBookings,
    } satisfies StaffBookingListResponse)
  })

  it('renders booking list with customer, status, shoe badge, and lane', async () => {
    renderStaffBookings()

    expect(await screen.findByText('Alice Smith')).toBeInTheDocument()
    expect(screen.getByText('Bob Jones')).toBeInTheDocument()
    expect(screen.getByText('Charlie Brown')).toBeInTheDocument()
    expect(screen.getByText('Late Guest')).toBeInTheDocument()

    expect(screen.getByText('Shoes reserved')).toBeInTheDocument()
    expect(screen.getByText('Shoes issued')).toBeInTheDocument()
    expect(screen.getAllByText('No shoes').length).toBe(2)
  })

  it('filters bookings by status and check-in eligibility', async () => {
    renderStaffBookings()

    expect(await screen.findByText('Alice Smith')).toBeInTheDocument()

    // Filter "Ready for check-in"
    fireEvent.click(screen.getByRole('button', { name: /^Ready for check-in/ }))
    expect(screen.getByText('Alice Smith')).toBeInTheDocument()
    expect(screen.queryByText('Bob Jones')).not.toBeInTheDocument()
    expect(screen.queryByText('Charlie Brown')).not.toBeInTheDocument()

    // Filter "In progress"
    fireEvent.click(screen.getByRole('button', { name: /^In progress/ }))
    expect(screen.queryByText('Alice Smith')).not.toBeInTheDocument()
    expect(screen.getByText('Charlie Brown')).toBeInTheDocument()

    // Back to "All"
    fireEvent.click(screen.getByRole('button', { name: /^All/ }))
    expect(screen.getByText('Alice Smith')).toBeInTheDocument()
    expect(screen.getByText('Bob Jones')).toBeInTheDocument()
  })

  it('checks in a booking when Check In button is clicked', async () => {
    apiMocks.checkInStaffBooking.mockResolvedValue(mockBookings[0])
    renderStaffBookings()

    expect(await screen.findByText('Alice Smith')).toBeInTheDocument()

    const aliceRow = screen.getByText('Alice Smith').closest('tr')!
    const checkInBtn = within(aliceRow).getByRole('button', { name: 'Check in' })
    fireEvent.click(checkInBtn)

    await waitFor(() => {
      expect(apiMocks.checkInStaffBooking).toHaveBeenCalledWith('booking-1')
    })
    expect(await screen.findByText(/Checked in Alice Smith on/)).toBeInTheDocument()
  })

  it('starts a session when Start button is clicked', async () => {
    apiMocks.startStaffBookingSession.mockResolvedValue(mockBookings[1])
    renderStaffBookings()

    expect(await screen.findByText('Bob Jones')).toBeInTheDocument()

    const bobRow = screen.getByText('Bob Jones').closest('tr')!
    const startBtn = within(bobRow).getByRole('button', { name: 'Start' })
    fireEvent.click(startBtn)

    await waitFor(() => {
      expect(apiMocks.startStaffBookingSession).toHaveBeenCalledWith('booking-2')
    })
    expect(await screen.findByText(/Started session for Bob Jones on/)).toBeInTheDocument()
  })

  it('completes a session when Complete button is clicked', async () => {
    apiMocks.completeStaffBookingSession.mockResolvedValue(mockBookings[2])
    renderStaffBookings()

    expect(await screen.findByText('Charlie Brown')).toBeInTheDocument()

    const charlieRow = screen.getByText('Charlie Brown').closest('tr')!
    const completeBtn = within(charlieRow).getByRole('button', { name: 'Complete' })
    fireEvent.click(completeBtn)

    await waitFor(() => {
      expect(apiMocks.completeStaffBookingSession).toHaveBeenCalledWith('booking-3')
    })
    expect(
      await screen.findByText(/Completed session for Charlie Brown\. Lane .* is now cleaning\./),
    ).toBeInTheDocument()
  })

  it('issues rental shoes when Issue shoes is clicked', async () => {
    apiMocks.issueStaffBookingShoes.mockResolvedValue(mockBookings[0])
    renderStaffBookings()

    expect(await screen.findByText('Alice Smith')).toBeInTheDocument()

    const aliceRow = screen.getByText('Alice Smith').closest('tr')!
    const issueBtn = within(aliceRow).getByRole('button', { name: 'Issue shoes' })
    fireEvent.click(issueBtn)

    await waitFor(() => {
      expect(apiMocks.issueStaffBookingShoes).toHaveBeenCalledWith('booking-1')
    })
    expect(await screen.findByText(/Issued rental shoes to Alice Smith\./)).toBeInTheDocument()
  })

  it('returns rental shoes when Return shoes is clicked', async () => {
    apiMocks.returnStaffBookingShoes.mockResolvedValue(mockBookings[1])
    renderStaffBookings()

    expect(await screen.findByText('Bob Jones')).toBeInTheDocument()

    const bobRow = screen.getByText('Bob Jones').closest('tr')!
    const returnBtn = within(bobRow).getByRole('button', { name: 'Return shoes' })
    fireEvent.click(returnBtn)

    await waitFor(() => {
      expect(apiMocks.returnStaffBookingShoes).toHaveBeenCalledWith('booking-2')
    })
    expect(await screen.findByText(/Recorded shoe return for Bob Jones\./)).toBeInTheDocument()
  })

  it('marks no-show when No-show is clicked', async () => {
    apiMocks.markStaffBookingNoShow.mockResolvedValue(mockBookings[3])
    renderStaffBookings()

    expect(await screen.findByText('Late Guest')).toBeInTheDocument()

    const lateRow = screen.getByText('Late Guest').closest('tr')!
    const noShowBtn = within(lateRow).getByRole('button', { name: 'No-show' })
    fireEvent.click(noShowBtn)

    await waitFor(() => {
      expect(apiMocks.markStaffBookingNoShow).toHaveBeenCalledWith('booking-4')
    })
    expect(await screen.findByText(/Marked booking for Late Guest as no-show\./)).toBeInTheDocument()
  })

  it('cancels booking via cancellation modal', async () => {
    apiMocks.cancelStaffBooking.mockResolvedValue(mockBookings[0])
    renderStaffBookings()

    expect(await screen.findByText('Alice Smith')).toBeInTheDocument()

    const cancelButtons = screen.getAllByRole('button', { name: 'Cancel' })
    fireEvent.click(cancelButtons[0])

    expect(await screen.findByRole('dialog')).toBeInTheDocument()
    expect(screen.getByText('Cancel booking?')).toBeInTheDocument()

    const reasonInput = screen.getByPlaceholderText('Customer requested cancellation')
    fireEvent.change(reasonInput, { target: { value: 'Customer feeling sick' } })

    const confirmBtn = screen.getByRole('button', { name: 'Confirm cancellation' })
    fireEvent.click(confirmBtn)

    await waitFor(() => {
      expect(apiMocks.cancelStaffBooking).toHaveBeenCalledWith(
        'booking-1',
        'Customer feeling sick',
      )
    })
    expect(await screen.findByText(/Cancelled booking for Alice Smith\./)).toBeInTheDocument()
  })

  it('hides Cancel and No-show buttons for floor staff who lack bookings.manage permission', async () => {
    renderStaffBookings(staffUser)

    expect(await screen.findByText('Alice Smith')).toBeInTheDocument()

    // Floor staff can still check-in, start, complete, issue, return shoes
    expect(screen.getAllByRole('button', { name: 'Check in' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: 'Start' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Complete' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Issue shoes' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Return shoes' })).toBeInTheDocument()

    // But Cancel and No-show are strictly gated behind bookings.manage
    expect(screen.queryAllByRole('button', { name: 'Cancel' })).toHaveLength(0)
    expect(screen.queryAllByRole('button', { name: 'No-show' })).toHaveLength(0)
  })

  it('shows Cancel and No-show buttons for manager who has bookings.manage permission', async () => {
    renderStaffBookings(managerUser)

    expect(await screen.findByText('Alice Smith')).toBeInTheDocument()

    // Manager can access Cancel and No-show
    expect(screen.getAllByRole('button', { name: 'Cancel' }).length).toBeGreaterThan(0)
    expect(screen.getAllByRole('button', { name: 'No-show' }).length).toBeGreaterThan(0)
  })
})
