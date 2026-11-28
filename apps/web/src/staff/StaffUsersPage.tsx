import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
} from 'react'
import type {
  StaffRole,
  StaffUser,
} from '@bowlbox/shared'

import {
  createStaffUser,
  fetchStaffUsers,
  getApiErrorMessage,
  updateStaffUser,
} from '../api/client.ts'
import { useStaffAuth } from './StaffAuthProvider.tsx'

const roleOptions: Array<{ value: StaffRole; label: string }> = [
  { value: 'receptionist', label: 'Receptionist' },
  { value: 'staff', label: 'Staff' },
  { value: 'manager', label: 'Manager' },
]

const emptyForm = {
  displayName: '',
  email: '',
  role: 'staff' as StaffRole,
  password: '',
}

export function StaffUsersPage() {
  const { user: currentUser } = useStaffAuth()
  const [users, setUsers] = useState<StaffUser[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [form, setForm] = useState(emptyForm)
  const [creating, setCreating] = useState(false)
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  const loadUsers = useCallback(async () => {
    setError(null)

    try {
      const response = await fetchStaffUsers()
      setUsers(response.users)
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setCreating(true)
    setError(null)
    setNotice(null)

    try {
      const created = await createStaffUser(form)
      setUsers((current) =>
        [...current, created].sort((left, right) =>
          left.displayName.localeCompare(right.displayName),
        ),
      )
      setForm(emptyForm)
      setNotice(`Created ${created.displayName}'s staff account.`)
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setCreating(false)
    }
  }

  async function toggleActive(user: StaffUser) {
    setUpdatingId(user.id)
    setError(null)
    setNotice(null)

    try {
      const updated = await updateStaffUser(user.id, {
        active: !user.active,
      })
      setUsers((current) =>
        current.map((candidate) =>
          candidate.id === updated.id ? updated : candidate,
        ),
      )
      setNotice(
        `${updated.displayName}'s account is now ${
          updated.active ? 'active' : 'inactive'
        }.`,
      )
    } catch (caught) {
      setError(getApiErrorMessage(caught))
    } finally {
      setUpdatingId(null)
    }
  }

  return (
    <div className="staff-dashboard">
      <section className="staff-panel staff-users-hero">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Venue team</p>
            <h1>Staff access</h1>
          </div>
          <span className="staff-count staff-count--highlight">
            {users.length} account{users.length === 1 ? '' : 's'}
          </span>
        </div>
        <p>
          Managers can create staff accounts, assign roles, and deactivate
          access. Role permissions are checked again by the API on every
          request.
        </p>
      </section>

      {error ? (
        <p className="staff-alert" role="alert">
          {error}
        </p>
      ) : null}

      {notice ? (
        <p className="staff-notice" role="status">
          {notice}
        </p>
      ) : null}

      <section className="staff-panel staff-user-create-panel">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Onboard team member</p>
            <h2>Create staff account</h2>
          </div>
        </div>
        <form className="staff-form staff-form--grid" onSubmit={handleCreate}>
          <label className="staff-field">
            <span>Display name</span>
            <input
              value={form.displayName}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  displayName: event.target.value,
                }))
              }
              autoComplete="name"
              placeholder="e.g. Jordan Miller"
              required
            />
          </label>

          <label className="staff-field">
            <span>Email address</span>
            <input
              type="email"
              value={form.email}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  email: event.target.value,
                }))
              }
              autoComplete="email"
              placeholder="staff@bowlbox.internal"
              required
            />
          </label>

          <label className="staff-field">
            <span>Role</span>
            <select
              value={form.role}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  role: event.target.value as StaffRole,
                }))
              }
            >
              {roleOptions.map((role) => (
                <option key={role.value} value={role.value}>
                  {role.label}
                </option>
              ))}
            </select>
          </label>

          <label className="staff-field">
            <span>Temporary password</span>
            <input
              type="password"
              value={form.password}
              onChange={(event) =>
                setForm((current) => ({
                  ...current,
                  password: event.target.value,
                }))
              }
              autoComplete="new-password"
              minLength={12}
              placeholder="Min 12 characters"
              required
            />
            <small>At least 12 characters.</small>
          </label>

          <div className="staff-form-submit-row">
            <button
              className="staff-primary-button staff-create-user-btn"
              type="submit"
              disabled={creating}
            >
              {creating ? 'Creating...' : 'Create account'}
            </button>
          </div>
        </form>
      </section>

      <section className="staff-panel">
        <div className="staff-panel__heading">
          <div>
            <p className="eyebrow">Active roster</p>
            <h2>Venue accounts</h2>
          </div>
        </div>

        {loading ? (
          <p role="status" className="staff-loading-indicator">
            Loading staff accounts...
          </p>
        ) : (
          <div className="staff-table-wrap">
            <table className="staff-table staff-users-table">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Email</th>
                  <th scope="col">Role</th>
                  <th scope="col">Status</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const isSelf = user.id === currentUser?.id

                  return (
                    <tr key={user.id} className={!user.active ? 'staff-row--inactive' : ''}>
                      <td>
                        <div className="staff-user-cell">
                          <span className="staff-user-avatar">
                            {user.displayName.charAt(0).toUpperCase()}
                          </span>
                          <div>
                            <strong>
                              {user.displayName}
                              {isSelf ? ' (you)' : ''}
                            </strong>
                            {isSelf ? (
                              <span className="staff-self-tag">Current Session</span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="staff-monospace-email">{user.email}</span>
                      </td>
                      <td>
                        <span className={`staff-role-badge staff-role-badge--${user.role}`}>
                          {user.role}
                        </span>
                      </td>
                      <td>
                        <span
                          className={
                            user.active
                              ? 'staff-status is-active'
                              : 'staff-status'
                          }
                        >
                          {user.active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="staff-table__action">
                        <button
                          className={`staff-text-button staff-user-toggle-btn ${user.active ? 'staff-user-toggle-btn--deactivate' : 'staff-user-toggle-btn--reactivate'}`}
                          type="button"
                          disabled={isSelf || updatingId === user.id}
                          onClick={() => {
                            void toggleActive(user)
                          }}
                        >
                          {updatingId === user.id
                            ? 'Updating...'
                            : user.active
                              ? 'Deactivate'
                              : 'Reactivate'}
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
