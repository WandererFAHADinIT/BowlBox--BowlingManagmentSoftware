import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  demoVenue,
  permissionsForRole,
  staffSessionResponseSchema,
  staffUserSchema,
  type ApiErrorResponse,
  type StaffRole,
  type StaffSessionResponse,
} from '@bowlbox/shared'

import { createApp } from './app.js'
import {
  resetLoginRateLimits,
} from './auth/login-rate-limit.js'
import { hashPassword } from './auth/password.js'
import type { AuthenticatedStaff } from './auth/types.js'
import { env } from './config/env.js'
import { prisma } from './db/prisma.js'
import { StaffError } from './http/staff-error.js'
import { updateStaffUser } from './services/staff-users.js'

interface ApiResult {
  status: number
  body: unknown
  headers: Headers
}

interface ApiOptions {
  origin?: string | null
}

let server: Server
let baseUrl = ''
const testVenueId = `staff-test-${randomUUID()}`
const testEmailDomain = `staff-test-${randomUUID()}.example.com`
const managerPassword = 'correct horse battery'
const otherPassword = 'another correct battery'
const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS'])

function email(label: string): string {
  return `${label}.${randomUUID()}@${testEmailDomain}`
}

async function api(
  path: string,
  init: RequestInit = {},
  cookie?: string,
  options: ApiOptions = {},
): Promise<ApiResult> {
  const headers = new Headers(init.headers)
  const method = (init.method ?? 'GET').toUpperCase()

  if (cookie) {
    headers.set('cookie', cookie)
  }

  if (
    options.origin !== null &&
    !safeMethods.has(method) &&
    !headers.has('origin')
  ) {
    headers.set('origin', options.origin ?? env.trustedWebOrigin)
  }

  const response = await fetch(`${baseUrl}${path}`, {
    ...init,
    headers,
  })
  const text = await response.text()

  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
    headers: response.headers,
  }
}

function jsonBody(body: unknown): Pick<RequestInit, 'body' | 'headers'> {
  return {
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  }
}

async function loginRequest(
  emailAddress: string,
  password: string,
): Promise<ApiResult> {
  return api('/api/staff/auth/login', {
    method: 'POST',
    ...jsonBody({
      email: emailAddress,
      password,
    }),
  })
}

async function login(
  emailAddress: string,
  password = managerPassword,
): Promise<{ cookie: string; session: StaffSessionResponse }> {
  const result = await loginRequest(emailAddress, password)

  assert.equal(result.status, 200)
  const session = staffSessionResponseSchema.parse(result.body)
  const cookie = sessionCookie(result)

  return { cookie, session }
}

function sessionCookie(result: ApiResult): string {
  const setCookie = result.headers.get('set-cookie')

  assert.ok(setCookie, 'Login must set a session cookie.')
  assert.match(setCookie, /HttpOnly/i)
  assert.match(setCookie, /SameSite=Lax/i)
  assert.match(setCookie, /Path=\/api\/staff/i)

  const pair = setCookie.split(';')[0]

  assert.ok(pair?.startsWith('bowlbox_staff_session='))
  return pair
}

function errorCode(result: ApiResult): string {
  return (result.body as ApiErrorResponse).error.code
}

async function createStaff(options: {
  role?: StaffRole
  active?: boolean
  password?: string
} = {}) {
  return prisma.staffUser.create({
    data: {
      venueId: testVenueId,
      email: email(options.role ?? 'staff'),
      displayName: `${options.role ?? 'staff'} test account`,
      passwordHash: await hashPassword(
        options.password ?? managerPassword,
      ),
      role: options.role ?? 'staff',
      active: options.active ?? true,
    },
  })
}

function actorFor(
  user: Awaited<ReturnType<typeof createStaff>>,
): AuthenticatedStaff {
  return {
    sessionId: randomUUID(),
    expiresAt: new Date(Date.now() + 60_000),
    user: {
      id: user.id,
      venueId: user.venueId,
      email: user.email,
      displayName: user.displayName,
      role: user.role,
      active: user.active,
    },
    permissions: permissionsForRole(user.role),
  }
}

async function waitForAdvisoryLockWaiters(
  expected: number,
  timeoutMs = 5_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs

  while (Date.now() < deadline) {
    const rows = await prisma.$queryRaw<Array<{ count: number }>>`
      SELECT count(*)::int AS count
      FROM pg_locks
      WHERE locktype = 'advisory' AND NOT granted
    `

    if ((rows[0]?.count ?? 0) >= expected) {
      return
    }

    await new Promise((resolve) => {
      setTimeout(resolve, 10)
    })
  }

  throw new Error(
    'Timed out waiting for concurrent staff updates to block on the venue advisory lock.',
  )
}

async function createTestVenue(): Promise<void> {
  await prisma.venue.create({
    data: {
      id: testVenueId,
      name: 'Staff Test Venue',
      timezone: demoVenue.timezone,
      openingTime: demoVenue.openingTime,
      closingTime: demoVenue.closingTime,
      playDurationMinutes: demoVenue.playDurationMinutes,
      cleanupDurationMinutes: demoVenue.cleanupDurationMinutes,
      bookingIntervalMinutes: demoVenue.bookingIntervalMinutes,
      bookingWindowDays: demoVenue.bookingWindowDays,
      holdDurationMinutes: demoVenue.holdDurationMinutes,
      currency: demoVenue.currency,
      maxBowlersPerLane: demoVenue.maxBowlersPerLane,
      lanePriceMinor: demoVenue.pricing.lanePerSessionMinor,
      shoeRentalPerPairMinor:
        demoVenue.pricing.shoeRentalPerPairMinor,
    },
  })
}

async function resetStaffData(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "audit_events" DISABLE TRIGGER "audit_events_prevent_truncate"',
  )

  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "audit_events"')
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "audit_events" ENABLE TRIGGER "audit_events_prevent_truncate"',
    )
  }

  await prisma.staffUser.deleteMany({
    where: {
      venueId: testVenueId,
    },
  })
}

describe('staff authentication and access control', { concurrency: false }, () => {
  before(async () => {
    await createTestVenue()

    await new Promise<void>((resolve) => {
      server = createApp().listen(0, '127.0.0.1', () => {
        resolve()
      })
    })

    const address = server.address()

    assert.ok(address && typeof address !== 'string')
    baseUrl = `http://127.0.0.1:${address.port}`
  })

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => {
        if (error) {
          reject(error)
          return
        }

        resolve()
      })
    })

    await resetStaffData()
    await prisma.venue.delete({
      where: {
        id: testVenueId,
      },
    })
    await prisma.$disconnect()
  })

  beforeEach(async () => {
    resetLoginRateLimits()
    await resetStaffData()
  })

  test('logs in, returns the session, and records the login audit event', async () => {
    const user = await createStaff({ role: 'manager' })
    const result = await loginRequest(user.email, managerPassword)

    assert.equal(result.status, 200)
    const session = staffSessionResponseSchema.parse(result.body)

    assert.equal(session.user.id, user.id)
    assert.equal(session.user.email, user.email)
    assert.equal(session.user.role, 'manager')
    assert.ok(session.permissions.includes('staff.manage'))
    assert.ok(session.permissions.includes('audit.view'))
    assert.equal('passwordHash' in session.user, false)

    const cookie = sessionCookie(result)
    const me = await api('/api/staff/auth/me', {}, cookie)

    assert.equal(me.status, 200)
    const current = staffSessionResponseSchema.parse(me.body)
    assert.equal(current.user.id, user.id)

    const refreshed = await prisma.staffUser.findUniqueOrThrow({
      where: {
        id: user.id,
      },
    })
    assert.ok(refreshed.lastLoginAt)

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: testVenueId,
          action: 'staff.login',
          actorStaffId: user.id,
        },
      }),
      1,
    )
  })

  test('rejects incorrect passwords and inactive accounts without a session', async () => {
    const activeUser = await createStaff({ role: 'manager' })
    const inactiveUser = await createStaff({
      role: 'manager',
      active: false,
    })

    const wrongPassword = await loginRequest(
      activeUser.email,
      'definitely wrong',
    )
    assert.equal(wrongPassword.status, 401)
    assert.equal(errorCode(wrongPassword), 'invalid_credentials')
    assert.equal(wrongPassword.headers.get('set-cookie'), null)

    const inactive = await loginRequest(
      inactiveUser.email,
      managerPassword,
    )
    assert.equal(inactive.status, 401)
    assert.equal(errorCode(inactive), 'invalid_credentials')
    assert.equal(inactive.headers.get('set-cookie'), null)

    assert.equal(
      await prisma.staffSession.count({
        where: {
          staffUserId: {
            in: [activeUser.id, inactiveUser.id],
          },
        },
      }),
      0,
    )
  })

  test('rate-limits repeated failed sign-in attempts', async () => {
    const user = await createStaff({ role: 'manager' })

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const result = await loginRequest(user.email, 'wrong password')
      assert.equal(result.status, 401)
    }

    const blocked = await loginRequest(user.email, managerPassword)

    assert.equal(blocked.status, 429)
    assert.equal(errorCode(blocked), 'too_many_login_attempts')
    assert.ok(Number(blocked.headers.get('retry-after')) > 0)
  })

  test('requires a trusted Origin for state-changing staff requests', async () => {
    const user = await createStaff({ role: 'manager' })
    const { cookie } = await login(user.email)
    const newUser = {
      email: email('origin'),
      displayName: 'Origin Test',
      role: 'staff' as const,
      password: otherPassword,
    }

    const missingOrigin = await api(
      '/api/staff/users',
      {
        method: 'POST',
        ...jsonBody(newUser),
      },
      cookie,
      { origin: null },
    )
    assert.equal(missingOrigin.status, 403)
    assert.equal(errorCode(missingOrigin), 'origin_required')

    const invalidOrigin = await api(
      '/api/staff/users',
      {
        method: 'POST',
        ...jsonBody(newUser),
      },
      cookie,
      { origin: 'https://attacker.example' },
    )
    assert.equal(invalidOrigin.status, 403)
    assert.equal(errorCode(invalidOrigin), 'untrusted_origin')

    const validOrigin = await api(
      '/api/staff/users',
      {
        method: 'POST',
        ...jsonBody(newUser),
      },
      cookie,
    )
    assert.equal(validOrigin.status, 201)
    staffUserSchema.parse(validOrigin.body)

    assert.equal(
      await prisma.staffUser.count({
        where: {
          venueId: testVenueId,
          email: newUser.email.toLowerCase(),
        },
      }),
      1,
    )
  })

  test('logout is idempotent and never writes duplicate audit events', async () => {
    const user = await createStaff({ role: 'manager' })
    const { cookie } = await login(user.email)

    const [firstLogout, concurrentLogout] = await Promise.all([
      api(
        '/api/staff/auth/logout',
        {
          method: 'POST',
        },
        cookie,
      ),
      api(
        '/api/staff/auth/logout',
        {
          method: 'POST',
        },
        cookie,
      ),
    ])
    const repeatedLogout = await api(
      '/api/staff/auth/logout',
      {
        method: 'POST',
      },
      cookie,
    )

    assert.equal(firstLogout.status, 204)
    assert.equal(concurrentLogout.status, 204)
    assert.equal(repeatedLogout.status, 204)
    assert.match(
      firstLogout.headers.get('set-cookie') ?? '',
      /bowlbox_staff_session=;/i,
    )
    assert.match(
      concurrentLogout.headers.get('set-cookie') ?? '',
      /bowlbox_staff_session=;/i,
    )
    assert.match(
      repeatedLogout.headers.get('set-cookie') ?? '',
      /bowlbox_staff_session=;/i,
    )

    const me = await api('/api/staff/auth/me', {}, cookie)
    assert.equal(me.status, 401)

    const sessions = await prisma.staffSession.findMany({
      where: {
        staffUserId: user.id,
      },
    })

    assert.equal(sessions.length, 1)
    assert.ok(sessions[0]?.revokedAt)

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: testVenueId,
          action: 'staff.logout',
          actorStaffId: user.id,
        },
      }),
      1,
    )
  })

  test('logout clears the cookie for missing or expired sessions', async () => {
    const user = await createStaff({ role: 'manager' })
    const { cookie } = await login(user.email)

    const missing = await api('/api/staff/auth/logout', {
      method: 'POST',
    })
    assert.equal(missing.status, 204)
    assert.match(
      missing.headers.get('set-cookie') ?? '',
      /bowlbox_staff_session=;/i,
    )

    const session = await prisma.staffSession.findFirstOrThrow({
      where: {
        staffUserId: user.id,
      },
    })

    await prisma.staffSession.update({
      where: {
        id: session.id,
      },
      data: {
        expiresAt: new Date(0),
      },
    })

    const expired = await api(
      '/api/staff/auth/logout',
      {
        method: 'POST',
      },
      cookie,
    )
    assert.equal(expired.status, 204)
    assert.match(
      expired.headers.get('set-cookie') ?? '',
      /bowlbox_staff_session=;/i,
    )

    const expiredSession = await prisma.staffSession.findUniqueOrThrow({
      where: {
        id: session.id,
      },
    })
    assert.equal(expiredSession.revokedAt, null)

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: testVenueId,
          action: 'staff.logout',
          actorStaffId: user.id,
        },
      }),
      0,
    )
  })

  test('enforces role permissions for staff management and audit access', async () => {
    const manager = await createStaff({ role: 'manager' })
    const managerLogin = await login(manager.email)

    const createReceptionist = await api(
      '/api/staff/users',
      {
        method: 'POST',
        ...jsonBody({
          email: email('receptionist'),
          displayName: 'Front Desk',
          role: 'receptionist',
          password: otherPassword,
        }),
      },
      managerLogin.cookie,
    )

    assert.equal(createReceptionist.status, 201)
    const receptionist = staffUserSchema.parse(createReceptionist.body)
    assert.equal(receptionist.role, 'receptionist')
    assert.equal('passwordHash' in receptionist, false)

    const receptionistLogin = await login(
      receptionist.email,
      otherPassword,
    )

    const listed = await api(
      '/api/staff/users',
      {},
      receptionistLogin.cookie,
    )
    assert.equal(listed.status, 200)

    const forbiddenCreate = await api(
      '/api/staff/users',
      {
        method: 'POST',
        ...jsonBody({
          email: email('forbidden'),
          displayName: 'Forbidden Account',
          role: 'staff',
          password: otherPassword,
        }),
      },
      receptionistLogin.cookie,
    )
    assert.equal(forbiddenCreate.status, 403)
    assert.equal(errorCode(forbiddenCreate), 'forbidden')

    const createStaffMember = await api(
      '/api/staff/users',
      {
        method: 'POST',
        ...jsonBody({
          email: email('staff'),
          displayName: 'Lane Staff',
          role: 'staff',
          password: otherPassword,
        }),
      },
      managerLogin.cookie,
    )
    assert.equal(createStaffMember.status, 201)
    const staffMember = staffUserSchema.parse(createStaffMember.body)
    const staffLogin = await login(staffMember.email, otherPassword)

    const forbiddenAudit = await api(
      '/api/staff/audit',
      {},
      staffLogin.cookie,
    )
    assert.equal(forbiddenAudit.status, 403)

    const audit = await api('/api/staff/audit', {}, managerLogin.cookie)
    assert.equal(audit.status, 200)
    const auditBody = audit.body as {
      events: Array<{ action: string }>
    }
    assert.ok(
      auditBody.events.some(
        (event) => event.action === 'staff.user_created',
      ),
    )
    assert.ok(
      auditBody.events.some((event) => event.action === 'staff.login'),
    )

    const unauthenticated = await api('/api/staff/users')
    assert.equal(unauthenticated.status, 401)
    assert.equal(
      errorCode(unauthenticated),
      'authentication_required',
    )
  })

  test('protects the last manager and revokes sessions on deactivation', async () => {
    const manager = await createStaff({ role: 'manager' })
    const managerLogin = await login(manager.email)

    const selfDeactivate = await api(
      `/api/staff/users/${manager.id}`,
      {
        method: 'PATCH',
        ...jsonBody({ active: false }),
      },
      managerLogin.cookie,
    )
    assert.equal(selfDeactivate.status, 409)
    assert.equal(errorCode(selfDeactivate), 'cannot_deactivate_self')

    const demoteLastManager = await api(
      `/api/staff/users/${manager.id}`,
      {
        method: 'PATCH',
        ...jsonBody({ role: 'staff' }),
      },
      managerLogin.cookie,
    )
    assert.equal(demoteLastManager.status, 409)
    assert.equal(errorCode(demoteLastManager), 'last_manager_required')

    const secondManager = await createStaff({ role: 'manager' })
    const secondLogin = await login(secondManager.email)

    const deactivateSecond = await api(
      `/api/staff/users/${secondManager.id}`,
      {
        method: 'PATCH',
        ...jsonBody({ active: false }),
      },
      managerLogin.cookie,
    )
    assert.equal(deactivateSecond.status, 200)
    const updated = staffUserSchema.parse(deactivateSecond.body)
    assert.equal(updated.active, false)

    const secondMe = await api(
      '/api/staff/auth/me',
      {},
      secondLogin.cookie,
    )
    assert.equal(secondMe.status, 401)

    assert.equal(
      await prisma.auditEvent.count({
        where: {
          venueId: testVenueId,
          action: 'staff.user_updated',
          entityId: secondManager.id,
        },
      }),
      1,
    )
  })

  test(
    'serializes concurrent last-manager deactivation attempts',
    { timeout: 15_000 },
    async () => {
      const managerA = await createStaff({ role: 'manager' })
      const managerB = await createStaff({ role: 'manager' })
      const actorA = actorFor(managerA)
      const actorB = actorFor(managerB)

      let releaseLock!: () => void
      const release = new Promise<void>((resolve) => {
        releaseLock = resolve
      })
      let signalAcquired!: () => void
      const acquired = new Promise<void>((resolve) => {
        signalAcquired = resolve
      })

      const lockHolder = prisma.$transaction(
        async (transaction) => {
          await transaction.$executeRaw`
            SELECT pg_advisory_xact_lock(hashtext(${testVenueId}))
          `
          signalAcquired()
          await release
        },
        { timeout: 10_000 },
      )

      await acquired

      const attempts = [
        updateStaffUser({
          venueId: testVenueId,
          actor: actorA,
          staffUserId: managerB.id,
          request: { active: false },
        }),
        updateStaffUser({
          venueId: testVenueId,
          actor: actorB,
          staffUserId: managerA.id,
          request: { active: false },
        }),
      ]

      let waitError: unknown

      try {
        await waitForAdvisoryLockWaiters(2)
      } catch (error) {
        waitError = error
      } finally {
        releaseLock()
      }

      const results = await Promise.allSettled(attempts)
      await lockHolder

      if (waitError) {
        throw waitError
      }

      const fulfilled = results.filter(
        (result) => result.status === 'fulfilled',
      )
      const rejected = results.filter(
        (result) => result.status === 'rejected',
      )

      assert.equal(fulfilled.length, 1)
      assert.equal(rejected.length, 1)

      const failure = rejected[0]

      if (!failure || failure.status !== 'rejected') {
        throw new Error('Expected one concurrent update to fail.')
      }

      assert.ok(failure.reason instanceof StaffError)
      assert.equal(failure.reason.code, 'last_manager_required')

      assert.equal(
        await prisma.staffUser.count({
          where: {
            venueId: testVenueId,
            role: 'manager',
            active: true,
          },
        }),
        1,
      )
    },
  )

  test('keeps audit events append-only at the database level', async () => {
    const user = await createStaff({ role: 'manager' })
    await login(user.email)

    const event = await prisma.auditEvent.findFirstOrThrow({
      where: {
        venueId: testVenueId,
      },
    })

    await assert.rejects(
      prisma.auditEvent.update({
        where: {
          id: event.id,
        },
        data: {
          action: 'tampered',
        },
      }),
      /append-only/i,
    )

    await assert.rejects(
      prisma.auditEvent.delete({
        where: {
          id: event.id,
        },
      }),
      /append-only/i,
    )

    await assert.rejects(
      prisma.$executeRawUnsafe('TRUNCATE TABLE "audit_events"'),
      /append-only/i,
    )
  })
})
