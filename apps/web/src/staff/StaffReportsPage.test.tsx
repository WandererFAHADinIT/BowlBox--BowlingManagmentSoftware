import {
  demoVenue,
  rolePermissions,
  type StaffReportsResponse,
  type StaffSessionResponse,
  type StaffUser,
} from '@bowlbox/shared'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type * as ApiClient from '../api/client.ts'
import { StaffApp } from './StaffApp.tsx'
import { StaffAuthProvider } from './StaffAuthProvider.tsx'

const apiMocks = vi.hoisted(() => ({
  fetchStaffSession: vi.fn(),
  fetchStaffReports: vi.fn(),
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
  venueId: demoVenue.id,
  email: 'manager@example.com',
  displayName: 'Duty Manager',
  role: 'manager',
  active: true,
  lastLoginAt: null,
  createdAt: '2026-11-14T10:00:00.000Z',
  updatedAt: '2026-11-14T10:00:00.000Z',
}

const staffUser: StaffUser = {
  id: '22222222-2222-4222-8222-222222222222',
  venueId: demoVenue.id,
  email: 'staff@example.com',
  displayName: 'Floor Staff',
  role: 'staff',
  active: true,
  lastLoginAt: null,
  createdAt: '2026-11-14T10:00:00.000Z',
  updatedAt: '2026-11-14T10:00:00.000Z',
}

const mockReports: StaffReportsResponse = {
  venueId: demoVenue.id,
  venueName: demoVenue.name,
  currency: 'PKR',
  timezone: 'Asia/Karachi',
  dateRange: {
    startDate: '2026-11-13',
    endDate: '2026-11-19',
    daysCount: 7,
  },
  bookingReport: {
    totalBookings: 35,
    onlineBookings: 20,
    walkInBookings: 15,
    byStatus: {
      confirmed: 4,
      checkedIn: 2,
      inProgress: 1,
      completed: 25,
      cancelled: 2,
      noShow: 1,
    },
    cancellationCount: 2,
    noShowCount: 1,
    dailyBreakdown: [
      {
        date: '2026-11-19',
        total: 5,
        online: 3,
        walkIn: 2,
        completed: 4,
        cancelled: 1,
        noShow: 0,
      },
    ],
  },
  revenueReport: {
    currency: 'PKR',
    cashMinor: 750000,
    cashCount: 15,
    onlineMinor: 1000000,
    onlineCount: 20,
    totalMinor: 1750000,
    totalCount: 35,
    dailyBreakdown: [
      {
        date: '2026-11-19',
        cashMinor: 100000,
        onlineMinor: 150000,
        totalMinor: 250000,
        paymentCount: 5,
      },
    ],
  },
  operationalReport: {
    completedSessions: 25,
    cancelledSessions: 2,
    noShowSessions: 1,
    walkInVsScheduled: {
      scheduledOnline: 20,
      scheduledWalkIn: 9,
      immediateWalkIn: 6,
    },
    laneUtilization: {
      totalOperatingHours: 98,
      totalLaneCapacityMinutes: 23520,
      utilizedMinutes: 780,
      utilizationRatePercent: 3.3,
      formulaDescription:
        'Utilized play minutes divided by total lane capacity minutes across the period.',
    },
    bowlersServed: 96,
    shoesRented: 72,
  },
}

function renderReports(user: StaffUser = managerUser) {
  const session: StaffSessionResponse = {
    user,
    permissions: [...rolePermissions[user.role]],
    expiresAt: '2026-11-20T10:00:00.000Z',
  }
  apiMocks.fetchStaffSession.mockResolvedValue(session)

  return render(
    <MemoryRouter initialEntries={['/staff/reports']}>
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

describe('StaffReportsPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.fetchStaffReports.mockResolvedValue(mockReports)
  })

  it('renders booking report with summary stats and daily breakdown table', async () => {
    renderReports(managerUser)

    expect(await screen.findByText(/Venue Operational Reports/)).toBeInTheDocument()
    expect(await screen.findByText('35 Total Bookings')).toBeInTheDocument()
    expect(screen.getByText('Online Bookings')).toBeInTheDocument()
    expect(screen.getByText('20')).toBeInTheDocument()
    expect(screen.getByText('Walk-in Bookings')).toBeInTheDocument()
    expect(screen.getByText('15')).toBeInTheDocument()

    expect(screen.getByText('Daily Booking Breakdown')).toBeInTheDocument()
    expect(screen.getByText('2026-11-19')).toBeInTheDocument()
  })

  it('switches to revenue report tab and displays financial breakdown', async () => {
    renderReports(managerUser)

    expect(await screen.findByText(/Venue Operational Reports/)).toBeInTheDocument()
    const revTab = screen.getByRole('button', { name: 'Revenue Report' })
    fireEvent.click(revTab)

    expect(await screen.findByRole('heading', { name: 'Revenue Breakdown', level: 2 })).toBeInTheDocument()
    expect(await screen.findByText('35 Payments')).toBeInTheDocument()
    expect(screen.getAllByText('Total Revenue')[0]).toBeInTheDocument()
    expect(screen.getByText(/Cash Payments/)).toBeInTheDocument()
    expect(screen.getByText(/15 payments/)).toBeInTheDocument()
    expect(screen.getByText(/Simulated Online Payments/)).toBeInTheDocument()
    expect(screen.getByText(/20 payments/)).toBeInTheDocument()
    expect(screen.getByText('Daily Revenue Breakdown')).toBeInTheDocument()
  })

  it('switches to operational report tab and displays lane utilization metrics', async () => {
    renderReports(managerUser)

    expect(await screen.findByText(/Venue Operational Reports/)).toBeInTheDocument()
    const opsTab = screen.getByRole('button', { name: 'Operations & Lane Utilization' })
    fireEvent.click(opsTab)

    expect(await screen.findByText(/Operational Metrics/)).toBeInTheDocument()
    expect(screen.getByText('Lane Utilization')).toBeInTheDocument()
    expect(screen.getByText('3.3%')).toBeInTheDocument()
    expect(screen.getByText(/780 play mins/)).toBeInTheDocument()
    expect(screen.getByText(/Bowlers Served/)).toBeInTheDocument()
    expect(screen.getByText('96')).toBeInTheDocument()
    expect(screen.getByText(/Rental Shoes Issued/)).toBeInTheDocument()
    expect(screen.getByText('72')).toBeInTheDocument()
    expect(screen.getByText(/Booking Intake Channels/)).toBeInTheDocument()
    expect(screen.getByText('Scheduled Online')).toBeInTheDocument()
    expect(screen.getByText('Scheduled Walk-in')).toBeInTheDocument()
    expect(screen.getByText('Immediate Walk-in')).toBeInTheDocument()
  })

  it('refetches when date preset button is clicked', async () => {
    renderReports(managerUser)

    expect(await screen.findByText(/Venue Operational Reports/)).toBeInTheDocument()
    const presetBtn = screen.getByRole('button', { name: 'Last 30 days' })
    fireEvent.click(presetBtn)

    await waitFor(() => {
      expect(apiMocks.fetchStaffReports).toHaveBeenCalledTimes(2)
    })
  })

  it('blocks access for staff role lacking reports.view', async () => {
    renderReports(staffUser)

    expect(
      await screen.findByRole('heading', {
        name: 'Your role cannot open this page.',
      }),
    ).toBeInTheDocument()
  })
})
