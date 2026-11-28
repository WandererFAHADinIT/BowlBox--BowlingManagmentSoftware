import type { ReactNode } from 'react'
import {
  Navigate,
  Outlet,
  useLocation,
} from 'react-router-dom'
import type { StaffPermission } from '@bowlbox/shared'

import { BrandMark } from '../ui/BrandMark.tsx'
import { useStaffAuth } from './StaffAuthProvider.tsx'

export function RequireStaffAuth() {
  const { status } = useStaffAuth()
  const location = useLocation()

  if (status === 'loading') {
    return (
      <main className="staff-loading-page">
        <BrandMark size={40} />
        <p role="status">
          <span className="bb-spinner" aria-hidden="true" />
          Loading staff access...
        </p>
      </main>
    )
  }

  if (status !== 'authenticated') {
    return (
      <Navigate
        to="/staff/login"
        replace
        state={{ from: location.pathname }}
      />
    )
  }

  return <Outlet />
}

export function RequireStaffPermission({
  permission,
  children,
}: {
  permission: StaffPermission
  children: ReactNode
}) {
  const { hasPermission } = useStaffAuth()

  if (!hasPermission(permission)) {
    return (
      <section className="staff-panel">
        <p className="eyebrow">Access denied</p>
        <h1>Your role cannot open this page.</h1>
        <p>Ask a venue manager if you need additional staff permissions.</p>
      </section>
    )
  }

  return children
}
