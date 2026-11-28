import {
  demoVenue,
  rolePermissions,
  type StaffDashboardOverview,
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
  fetchStaffDashboardOverview: vi.fn(),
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

const mockOverview: StaffDashboardOverview = {
  venueId: demoVenue.id,
  venueName: demoVenue.name,
  timezone: demoVenue.timezone,
  date: '2026-11-19',
  bookings: {
    total: 12,
    online: 7,
    walkIn: 5,
    confirmed: 3,
    checkedIn: 2,
    inProgress: 1,
    completed: 4,
    cancelled: 1,
    noShow: 1,
  },
  revenue: {
    currency: 'PKR',
    cashMinor: 250000,
    cashCount: 5,
    onlineMinor: 350000,
    onlineCount: 7,
    totalMinor: 600000,
    totalCount: 12,
  },
  lanes: demoVenue.lanes.map((lane, index) => ({
    ...lane,
    effectiveState: index === 0 ? 'occupied' : 'available',
    activeBlock:
      index === 2
        ? {
            id: 'block-1',
            venueId: demoVenue.id,
            laneId: lane.id,
            reason: 'cleaning',
            startAt: '2026-11-19T10:30:00+05:00',
            endAt: '2026-11-19T10:35:00+05:00',
            note: 'Post-match sanitation',
            createdByStaffId: managerUser.id,
            createdByDisplayName: managerUser.displayName,
            createdAt: '2026-11-19T10:30:00.000Z',
            endedByStaffId: null,
            endedByDisplayName: null,
            endedAt: null,
          }
        : null,
    upcomingBlocks: [],
  })),
}

function renderDashboard(user: StaffUser = managerUser) {
  const session: StaffSessionResponse = {
    user,
    permissions: [...rolePermissions[user.role]],
    expiresAt: '2026-11-20T10:00:00.000Z',
  }
  apiMocks.fetchStaffSession.mockResolvedValue(session)

  return render(
    <MemoryRouter initialEntries={['/staff']}>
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

describe('StaffDashboard', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.fetchStaffDashboardOverview.mockResolvedValue(mockOverview)
  })

  it('renders operational metrics with today date and booking source counts', async () => {
    renderDashboard(managerUser)

    expect(await screen.findByText('2026-11-19')).toBeInTheDocument()
    expect(screen.getByText('Asia/Karachi')).toBeInTheDocument()

    expect(screen.getByText('12 Total Bookings')).toBeInTheDocument()
    expect(screen.getByText(/Online: 7/)).toBeInTheDocument()
    expect(screen.getByText(/Walk-ins: 5/)).toBeInTheDocument()

    expect(screen.getByText('Confirmed')).toBeInTheDocument()
    expect(screen.getByText('3')).toBeInTheDocument()
    expect(screen.getByText('Checked In')).toBeInTheDocument()
    expect(screen.getByText('In Progress')).toBeInTheDocument()
    expect(screen.getByText('Completed')).toBeInTheDocument()
    expect(screen.getByText('4')).toBeInTheDocument()
  })

  it('renders realized revenue for manager and displays cash vs online breakdown', async () => {
    renderDashboard(managerUser)

    expect(await screen.findByText(/Today's Realized Revenue/)).toBeInTheDocument()
    expect(screen.getByText('12 Payments')).toBeInTheDocument()
    expect(screen.getByText(/Total Revenue/)).toBeInTheDocument()
    expect(screen.getByText(/Cash Payments/)).toBeInTheDocument()
    expect(screen.getByText(/Simulated Online/)).toBeInTheDocument()
    expect(screen.getByText(/5 cash transactions/)).toBeInTheDocument()
    expect(screen.getByText(/7 online transactions/)).toBeInTheDocument()
  })

  it('hides financial revenue card when user lacks financial permissions (floor staff)', async () => {
    const staffOverviewWithoutRevenue: StaffDashboardOverview = {
      ...mockOverview,
      revenue: null,
    }
    apiMocks.fetchStaffDashboardOverview.mockResolvedValue(staffOverviewWithoutRevenue)

    renderDashboard(staffUser)

    expect(await screen.findByText('12 Total Bookings')).toBeInTheDocument()
    expect(screen.queryByText(/Today's Realized Revenue/)).not.toBeInTheDocument()
  })

  it('displays empty state message when there are 0 bookings today', async () => {
    const emptyOverview: StaffDashboardOverview = {
      ...mockOverview,
      bookings: {
        total: 0,
        online: 0,
        walkIn: 0,
        confirmed: 0,
        checkedIn: 0,
        inProgress: 0,
        completed: 0,
        cancelled: 0,
        noShow: 0,
      },
      revenue: {
        currency: 'PKR',
        cashMinor: 0,
        cashCount: 0,
        onlineMinor: 0,
        onlineCount: 0,
        totalMinor: 0,
        totalCount: 0,
      },
    }
    apiMocks.fetchStaffDashboardOverview.mockResolvedValue(emptyOverview)

    renderDashboard(managerUser)

    expect(
      await screen.findByText(/No bookings scheduled for today yet/),
    ).toBeInTheDocument()
  })

  it('renders lane statuses and block notices', async () => {
    renderDashboard(managerUser)

    expect(await screen.findByRole('heading', { name: 'Lane 1' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Lane 2' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Lane 3' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Lane 4' })).toBeInTheDocument()
    expect(screen.getByText(/Post-match sanitation/)).toBeInTheDocument()
  })

  it('supports manual refresh', async () => {
    renderDashboard(managerUser)

    expect(await screen.findByText(/Operational Overview/)).toBeInTheDocument()
    const refreshBtn = await screen.findByRole('button', { name: 'Refresh' })
    fireEvent.click(refreshBtn)

    await waitFor(() => {
      expect(apiMocks.fetchStaffDashboardOverview).toHaveBeenCalledTimes(2)
    })
  })
})
