import {
  demoVenue,
  rolePermissions,
  type AuditEventListResponse,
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
  fetchStaffAuditEvents: vi.fn(),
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

const receptionistUser: StaffUser = {
  id: '33333333-3333-4333-8333-333333333333',
  venueId: demoVenue.id,
  email: 'reception@example.com',
  displayName: 'Front Desk',
  role: 'receptionist',
  active: true,
  lastLoginAt: null,
  createdAt: '2026-11-14T10:00:00.000Z',
  updatedAt: '2026-11-14T10:00:00.000Z',
}

const mockAuditList: AuditEventListResponse = {
  events: [
    {
      id: 'event-1',
      venueId: demoVenue.id,
      actorStaffId: managerUser.id,
      actorDisplayName: 'Duty Manager',
      actorRole: 'manager',
      action: 'booking.session_started',
      entityType: 'Booking',
      entityId: 'booking-abc',
      details: { laneId: 'lane-1' },
      createdAt: '2026-11-19T10:30:00.000Z',
    },
    {
      id: 'event-2',
      venueId: demoVenue.id,
      actorStaffId: null,
      actorDisplayName: null,
      actorRole: null,
      action: 'booking.hold_expired',
      entityType: 'Booking',
      entityId: 'booking-xyz',
      details: { reason: 'timeout' },
      createdAt: '2026-11-19T10:15:00.000Z',
    },
  ],
  total: 50,
  page: 1,
  limit: 25,
  totalPages: 2,
}

function renderAudit(user: StaffUser = managerUser) {
  const session: StaffSessionResponse = {
    user,
    permissions: [...rolePermissions[user.role]],
    expiresAt: '2026-11-20T10:00:00.000Z',
  }
  apiMocks.fetchStaffSession.mockResolvedValue(session)

  return render(
    <MemoryRouter initialEntries={['/staff/audit']}>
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

describe('StaffAuditPage', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    apiMocks.fetchStaffAuditEvents.mockResolvedValue(mockAuditList)
  })

  it('renders audit events table with actors, actions, and timestamps', async () => {
    renderAudit(managerUser)

    expect(await screen.findByText(/System Audit Log/)).toBeInTheDocument()
    expect(await screen.findByText('50 Events')).toBeInTheDocument()

    expect(screen.getAllByText('Duty Manager')[0]).toBeInTheDocument()
    expect(screen.getByText('booking.session_started')).toBeInTheDocument()
    expect(screen.getByText('booking.hold_expired')).toBeInTheDocument()
    expect(screen.getByText('System')).toBeInTheDocument()
  })

  it('toggles detail inspection view for an event', async () => {
    renderAudit(managerUser)

    expect(await screen.findByText(/System Audit Log/)).toBeInTheDocument()
    const inspectButtons = await screen.findAllByRole('button', { name: 'Inspect' })
    fireEvent.click(inspectButtons[0])

    expect(screen.getByText(/Event Details • booking\.session_started/)).toBeInTheDocument()
    expect(screen.getByText(/"laneId": "lane-1"/)).toBeInTheDocument()

    // Click Close
    const closeBtn = screen.getByRole('button', { name: 'Close' })
    fireEvent.click(closeBtn)
    expect(screen.queryByText(/"laneId": "lane-1"/)).not.toBeInTheDocument()
  })

  it('navigates pagination when next page is clicked', async () => {
    renderAudit(managerUser)

    expect(await screen.findByText(/System Audit Log/)).toBeInTheDocument()
    expect(await screen.findByText(/Page/)).toHaveTextContent('Page 1 of 2')

    const nextBtn = screen.getByRole('button', { name: 'Next' })
    fireEvent.click(nextBtn)

    await waitFor(() => {
      expect(apiMocks.fetchStaffAuditEvents).toHaveBeenCalledWith(
        expect.objectContaining({ page: 2 }),
        expect.any(AbortSignal),
      )
    })
  })

  it('submits filter query on form submission', async () => {
    renderAudit(managerUser)

    expect(await screen.findByText(/System Audit Log/)).toBeInTheDocument()
    const entitySelect = screen.getByRole('combobox')
    fireEvent.change(entitySelect, { target: { value: 'Booking' } })

    const filterBtn = screen.getByRole('button', { name: 'Filter' })
    fireEvent.click(filterBtn)

    await waitFor(() => {
      expect(apiMocks.fetchStaffAuditEvents).toHaveBeenCalledWith(
        expect.objectContaining({ entityType: 'Booking', page: 1 }),
        expect.any(AbortSignal),
      )
    })
  })

  it('blocks access for roles without audit.view permission (receptionist)', async () => {
    renderAudit(receptionistUser)

    expect(
      await screen.findByRole('heading', {
        name: 'Your role cannot open this page.',
      }),
    ).toBeInTheDocument()
  })
})
