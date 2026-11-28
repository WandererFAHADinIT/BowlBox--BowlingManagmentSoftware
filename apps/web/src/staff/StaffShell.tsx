import { useEffect, useState, type ReactNode } from 'react'
import {
  Link,
  NavLink,
  Outlet,
  useLocation,
  useNavigate,
} from 'react-router-dom'
import type { StaffPermission, StaffRole } from '@bowlbox/shared'

import { BrandMark, Wordmark } from '../ui/BrandMark.tsx'
import { useStaffAuth } from './StaffAuthProvider.tsx'

const roleLabels: Record<StaffRole, string> = {
  manager: 'Manager',
  receptionist: 'Receptionist',
  staff: 'Staff',
}

/** Small line icons, drawn on a 20px grid with the current text colour. */
const icons: Record<string, ReactNode> = {
  dashboard: <path d="M3 3h6v8H3zM11 3h6v5h-6zM11 10h6v7h-6zM3 13h6v4H3z" />,
  bookings: <path d="M4 4h12v13H4zM4 8h12M8 2v4M12 2v4" />,
  walkins: <path d="M8 6a2.5 2.5 0 1 0 0-.01M3.5 17c.5-3 2.3-4.5 4.5-4.5s4 1.5 4.5 4.5M14 7v6M11 10h6" />,
  cash: <path d="M2.5 5.5h15v9h-15zM10 12.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4zM5 8v4M15 8v4" />,
  lanes: <path d="M5 2.5v15M10 2.5v15M15 2.5v15M3 5h4M8 5h4M13 5h4" />,
  reports: <path d="M3 17h14M5 14V9M9 14V5M13 14v-3M17 14V7" />,
  audit: <path d="M10 2.5l6 2.5v4.5c0 4-2.6 6.8-6 8-3.4-1.2-6-4-6-8V5zM7.5 10l2 2 3.5-4" />,
  team: <path d="M7 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM2.5 16.5c.4-2.8 2.2-4.3 4.5-4.3s4.1 1.5 4.5 4.3M13.5 8a2 2 0 1 0 0-4M14 12.3c1.8.2 3.2 1.6 3.5 4.2" />,
  external: <path d="M8 4H4v12h12v-4M11 3h6v6M17 3l-8 8" />,
}

function NavIcon({ name }: { name: string }) {
  return (
    <svg
      className="staff-nav__icon"
      viewBox="0 0 20 20"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {icons[name]}
    </svg>
  )
}

interface NavItem {
  to: string
  label: string
  icon: string
  permission?: StaffPermission
  end?: boolean
}

const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  {
    label: 'Front desk',
    items: [
      { to: '/staff', label: 'Dashboard', icon: 'dashboard', end: true },
      { to: '/staff/bookings', label: 'Bookings', icon: 'bookings', permission: 'bookings.view' },
      { to: '/staff/walk-ins', label: 'Walk-ins', icon: 'walkins', permission: 'bookings.manage' },
      { to: '/staff/cash', label: 'Cash', icon: 'cash', permission: 'payments.cash' },
    ],
  },
  {
    label: 'Venue',
    items: [
      { to: '/staff/lanes', label: 'Lanes', icon: 'lanes', permission: 'lanes.view' },
      { to: '/staff/reports', label: 'Reports', icon: 'reports', permission: 'reports.view' },
      { to: '/staff/audit', label: 'Audit', icon: 'audit', permission: 'audit.view' },
      { to: '/staff/users', label: 'Team', icon: 'team', permission: 'staff.manage' },
    ],
  },
]

const PAGE_TITLES: Record<string, string> = {
  '/staff': 'Dashboard',
  '/staff/bookings': 'Bookings',
  '/staff/walk-ins': 'Walk-ins',
  '/staff/cash': 'Cash desk',
  '/staff/lanes': 'Lanes',
  '/staff/reports': 'Reports',
  '/staff/audit': 'Audit log',
  '/staff/users': 'Team',
}

export function StaffShell() {
  const { user, role, hasPermission, logout } = useStaffAuth()
  const navigate = useNavigate()
  const { pathname } = useLocation()
  const [signingOut, setSigningOut] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  // Close the mobile drawer whenever the route changes.
  useEffect(() => {
    setMenuOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!menuOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [menuOpen])

  async function handleLogout() {
    setSigningOut(true)

    try {
      await logout()
      navigate('/staff/login', { replace: true })
    } finally {
      setSigningOut(false)
    }
  }

  if (!user || !role) {
    return null
  }

  const pageTitle = PAGE_TITLES[pathname.replace(/\/$/, '')] ?? 'Staff console'
  const initials = user.displayName
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase()

  return (
    <div className={`staff-app${menuOpen ? ' is-menu-open' : ''}`}>
      <aside className="staff-sidebar" id="staff-sidebar">
        <Link className="staff-brand" to="/staff">
          <BrandMark />
          <span className="staff-brand__text">
            <Wordmark />
            <small>Staff console</small>
          </span>
        </Link>

        <nav className="staff-nav" aria-label="Staff">
          {NAV_GROUPS.map((group) => {
            const items = group.items.filter((item) => !item.permission || hasPermission(item.permission))
            if (!items.length) return null
            return (
              <div className="staff-nav__group" key={group.label}>
                <p className="staff-nav__group-label">{group.label}</p>
                {items.map((item) => (
                  <NavLink
                    key={item.to}
                    className={({ isActive }) => (isActive ? 'staff-nav__link is-active' : 'staff-nav__link')}
                    to={item.to}
                    end={item.end}
                  >
                    <NavIcon name={item.icon} />
                    {item.label}
                  </NavLink>
                ))}
              </div>
            )
          })}

          <div className="staff-nav__group">
            <Link className="staff-nav__link staff-nav__link--external" to="/book">
              <NavIcon name="external" />
              Public booking
            </Link>
          </div>
        </nav>

        <div className="staff-account">
          <span className="staff-account__avatar" aria-hidden="true">
            {initials}
          </span>
          <div className="staff-account__details">
            <strong>{user.displayName}</strong>
            <span className={`staff-role-badge staff-role-badge--${role}`}>{roleLabels[role]}</span>
          </div>
          <button
            className="staff-secondary-button staff-logout-button"
            type="button"
            onClick={() => {
              void handleLogout()
            }}
            disabled={signingOut}
          >
            {signingOut ? 'Signing out...' : 'Sign out'}
          </button>
        </div>
      </aside>

      <button
        type="button"
        className="staff-scrim"
        aria-label="Close menu"
        tabIndex={menuOpen ? 0 : -1}
        onClick={() => setMenuOpen(false)}
      />

      <div className="staff-content">
        <header className="staff-topbar">
          <button
            type="button"
            className="staff-menu-toggle"
            aria-expanded={menuOpen}
            aria-controls="staff-sidebar"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            onClick={() => setMenuOpen((value) => !value)}
          >
            <span aria-hidden="true" />
          </button>
          <Link className="staff-topbar__brand" to="/staff" aria-label="BowlBox staff dashboard">
            <BrandMark size={28} />
          </Link>
          <nav className="staff-breadcrumb" aria-label="Breadcrumb">
            <ol>
              <li>
                <Link to="/staff">Staff console</Link>
              </li>
              <li aria-current="page">{pageTitle}</li>
            </ol>
          </nav>
        </header>

        <main className="staff-main">
          <div className="staff-main__inner bb-route-enter" key={pathname}>
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  )
}
