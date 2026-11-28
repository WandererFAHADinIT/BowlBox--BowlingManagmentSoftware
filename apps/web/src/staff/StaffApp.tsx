import {
  Navigate,
  Route,
  Routes,
} from 'react-router-dom'

import { RequireStaffAuth, RequireStaffPermission } from './RequireStaffAuth.tsx'
import { StaffAuditPage } from './StaffAuditPage.tsx'
import { StaffBookingsPage } from './StaffBookingsPage.tsx'
import { StaffCashPage } from './StaffCashPage.tsx'
import { StaffDashboard } from './StaffDashboard.tsx'
import { StaffLanesPage } from './StaffLanesPage.tsx'
import { StaffLoginPage } from './StaffLoginPage.tsx'
import { StaffReportsPage } from './StaffReportsPage.tsx'
import { StaffShell } from './StaffShell.tsx'
import { StaffUsersPage } from './StaffUsersPage.tsx'
import { StaffWalkInPage } from './StaffWalkInPage.tsx'

export function StaffApp() {
  return (
    <Routes>
      <Route path="login" element={<StaffLoginPage />} />
      <Route element={<RequireStaffAuth />}>
        <Route element={<StaffShell />}>
          <Route index element={<StaffDashboard />} />
          <Route
            path="bookings"
            element={
              <RequireStaffPermission permission="bookings.view">
                <StaffBookingsPage />
              </RequireStaffPermission>
            }
          />
          <Route
            path="walk-ins"
            element={
              <RequireStaffPermission permission="bookings.manage">
                <StaffWalkInPage />
              </RequireStaffPermission>
            }
          />
          <Route
            path="cash"
            element={
              <RequireStaffPermission permission="payments.cash">
                <StaffCashPage />
              </RequireStaffPermission>
            }
          />
          <Route
            path="lanes"
            element={
              <RequireStaffPermission permission="lanes.view">
                <StaffLanesPage />
              </RequireStaffPermission>
            }
          />
          <Route
            path="reports"
            element={
              <RequireStaffPermission permission="reports.view">
                <StaffReportsPage />
              </RequireStaffPermission>
            }
          />
          <Route
            path="audit"
            element={
              <RequireStaffPermission permission="audit.view">
                <StaffAuditPage />
              </RequireStaffPermission>
            }
          />
          <Route
            path="users"
            element={
              <RequireStaffPermission permission="staff.manage">
                <StaffUsersPage />
              </RequireStaffPermission>
            }
          />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/staff" replace />} />
    </Routes>
  )
}
