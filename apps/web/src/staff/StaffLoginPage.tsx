import { useState, type FormEvent } from 'react'
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
} from 'react-router-dom'

import { getApiErrorMessage } from '../api/client.ts'
import { BrandMark, Wordmark } from '../ui/BrandMark.tsx'
import { useStaffAuth } from './StaffAuthProvider.tsx'

function redirectTarget(state: unknown): string {
  if (
    typeof state === 'object' &&
    state !== null &&
    'from' in state &&
    typeof state.from === 'string' &&
    state.from.startsWith('/staff')
  ) {
    return state.from
  }

  return '/staff'
}

export function StaffLoginPage() {
  const { status, login, loadError } = useStaffAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  if (status === 'authenticated') {
    return <Navigate to="/staff" replace />
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setError(null)
    setSubmitting(true)

    try {
      await login(email, password)
      navigate(redirectTarget(location.state), { replace: true })
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <main className="staff-auth-page">
      <section className="staff-auth-card" aria-labelledby="staff-login-title">
        <div className="staff-auth-brand-wrap">
          <Link className="staff-brand" to="/">
            <BrandMark />
            <span className="staff-brand__text">
              <Wordmark />
              <small>Staff console</small>
            </span>
          </Link>
          <span className="staff-auth-badge">Shift Portal</span>
        </div>

        <div className="staff-auth-heading">
          <p className="eyebrow">Team access</p>
          <h1 id="staff-login-title" className="bb-display">
            Sign in to the{' '}
            <em>venue desk.</em>
          </h1>
          <p>
            Use the staff account issued by your venue manager. Customer
            booking access remains available without signing in.
          </p>
        </div>

        {status === 'loading' ? (
          <p className="staff-inline-status" role="status">
            Checking your staff session...
          </p>
        ) : (
          <form className="staff-form" onSubmit={handleSubmit}>
            {loadError ? (
              <p className="staff-alert" role="alert">
                {loadError}
              </p>
            ) : null}

            <label className="staff-field">
              <span>Email address</span>
              <input
                type="email"
                name="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@venue.com"
                required
              />
            </label>

            <label className="staff-field">
              <span>Password</span>
              <input
                type="password"
                name="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••••••••"
                required
              />
            </label>

            {error ? (
              <p className="staff-alert" role="alert">
                {error}
              </p>
            ) : null}

            <button
              className="staff-primary-button staff-auth-submit"
              type="submit"
              disabled={submitting}
            >
              {submitting ? 'Signing in...' : 'Sign in'}
            </button>
          </form>
        )}

        <div className="staff-auth-footer">
          <Link to="/book">Back to public booking</Link>
          <span className="staff-auth-version" aria-hidden="true">
            BowlBox Ops v1.0
          </span>
        </div>
      </section>
    </main>
  )
}
