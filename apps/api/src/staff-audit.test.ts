import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { Server } from 'node:http'
import { after, before, beforeEach, describe, test } from 'node:test'

import {
  auditEventListResponseSchema,
  demoVenue,
  staffSessionResponseSchema,
  type ApiErrorResponse,
  type StaffSessionResponse,
} from '@bowlbox/shared'

import { createApp } from './app.js'
import { writeAuditEvent } from './audit/audit-events.js'
import { hashPassword } from './auth/password.js'
import { prisma } from './db/prisma.js'

assert.ok(
  process.env.DATABASE_URL?.includes('bowlbox_test'),
  'API integration tests must only run against the isolated bowlbox_test database.',
)

interface ApiResult {
  status: number
  body: unknown
  headers: Headers
}

let server: Server
let baseUrl = ''
let managerCookie = ''
let managerId = ''
let receptionistCookie = ''
let staffCookie = ''

const staffPassword = 'correct horse battery'
const managerEmail = `audit-mgr-${randomUUID()}@example.com`
const receptionistEmail = `audit-rec-${randomUUID()}@example.com`
const staffEmail = `audit-stf-${randomUUID()}@example.com`

function jsonBody(body: unknown): Pick<RequestInit, 'body' | 'headers'> {
  return {
    headers: {
      'content-type': 'application/json',
    },
    body: JSON.stringify(body),
  }
}

async function api(
  path: string,
  init: RequestInit = {},
  cookie = managerCookie,
): Promise<ApiResult> {
  const headers = new Headers(init.headers)
  const method = (init.method ?? 'GET').toUpperCase()

  if (cookie) {
    headers.set('cookie', cookie)
  }

  if (
    !['GET', 'HEAD', 'OPTIONS'].includes(method) &&
    !headers.has('origin')
  ) {
    headers.set('origin', 'http://localhost:5173')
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

function sessionCookie(result: ApiResult): string {
  const setCookie = result.headers.get('set-cookie')
  assert.ok(setCookie, 'Login must set a session cookie.')
  return setCookie.split(';')[0] ?? ''
}

async function login(
  emailAddress: string,
  password = staffPassword,
): Promise<{ cookie: string; session: StaffSessionResponse }> {
  const result = await api(
    '/api/staff/auth/login',
    {
      method: 'POST',
      ...jsonBody({
        email: emailAddress,
        password,
      }),
    },
    '',
  )

  assert.equal(result.status, 200)
  return {
    cookie: sessionCookie(result),
    session: staffSessionResponseSchema.parse(result.body),
  }
}

async function resetAuditEvents(): Promise<void> {
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "audit_events" DISABLE TRIGGER "audit_events_prevent_truncate"',
  )
  await prisma.$executeRawUnsafe(
    'ALTER TABLE "audit_events" DISABLE TRIGGER "audit_events_append_only"',
  )

  try {
    await prisma.$executeRawUnsafe('TRUNCATE TABLE "audit_events"')
  } finally {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "audit_events" ENABLE TRIGGER "audit_events_append_only"',
    )
    await prisma.$executeRawUnsafe(
      'ALTER TABLE "audit_events" ENABLE TRIGGER "audit_events_prevent_truncate"',
    )
  }
}

describe('staff audit API', { concurrency: false }, () => {
  before(async () => {
    await resetAuditEvents()

    await prisma.staffUser.deleteMany({
      where: {
        email: { in: [managerEmail, receptionistEmail, staffEmail] },
      },
    })

    const passwordHash = await hashPassword(staffPassword)

    const manager = await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: managerEmail,
        displayName: 'Duty Manager',
        role: 'manager',
        passwordHash,
      },
    })
    managerId = manager.id

    await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: receptionistEmail,
        displayName: 'Desk Receptionist',
        role: 'receptionist',
        passwordHash,
      },
    })

    await prisma.staffUser.create({
      data: {
        venueId: demoVenue.id,
        email: staffEmail,
        displayName: 'Floor Staff',
        role: 'staff',
        passwordHash,
      },
    })

    await new Promise<void>((resolve) => {
      server = createApp().listen(0, '127.0.0.1', () => {
        resolve()
      })
    })

    const address = server.address()
    assert.ok(address && typeof address !== 'string')
    baseUrl = `http://127.0.0.1:${address.port}`

    const managerLogin = await login(managerEmail)
    managerCookie = managerLogin.cookie

    const receptionistLogin = await login(receptionistEmail)
    receptionistCookie = receptionistLogin.cookie

    const staffLogin = await login(staffEmail)
    staffCookie = staffLogin.cookie
  })

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err)
        else resolve()
      })
    })

    await resetAuditEvents()
    await prisma.staffUser.deleteMany({
      where: {
        email: { in: [managerEmail, receptionistEmail, staffEmail] },
      },
    })
  })

  beforeEach(async () => {
    await resetAuditEvents()
  })

  test('rejects unauthenticated requests with 401', async () => {
    const res = await api('/api/staff/audit', {}, '')
    assert.equal(res.status, 401)
    const err = res.body as ApiErrorResponse
    assert.equal(err.error.code, 'authentication_required')
  })

  test('blocks non-manager staff roles (receptionist, floor staff) with 403', async () => {
    const resRec = await api('/api/staff/audit', {}, receptionistCookie)
    assert.equal(resRec.status, 403)
    const errRec = resRec.body as ApiErrorResponse
    assert.equal(errRec.error.code, 'forbidden')

    const resStaff = await api('/api/staff/audit', {}, staffCookie)
    assert.equal(resStaff.status, 403)
    const errStaff = resStaff.body as ApiErrorResponse
    assert.equal(errStaff.error.code, 'forbidden')
  })

  test('allows manager to list paginated audit events in reverse chronological order', async () => {
    // Record 5 events
    for (let i = 1; i <= 5; i++) {
      await writeAuditEvent(prisma, {
        venueId: demoVenue.id,
        action: `test.event_${i}`,
        entityType: 'Booking',
        entityId: `booking-${i}`,
        actorStaffId: managerId,
        actorRole: 'manager',
        details: { index: i },
      })
    }

    // Page 1, limit 2
    const resPage1 = await api('/api/staff/audit?page=1&limit=2', {}, managerCookie)
    assert.equal(resPage1.status, 200)

    const list1 = auditEventListResponseSchema.parse(resPage1.body)
    assert.equal(list1.total, 5)
    assert.equal(list1.page, 1)
    assert.equal(list1.limit, 2)
    assert.equal(list1.totalPages, 3)
    assert.equal(list1.events.length, 2)

    // Reverse chronological order: latest is index 5, then 4
    assert.equal(list1.events[0].action, 'test.event_5')
    assert.equal(list1.events[1].action, 'test.event_4')
    assert.equal(list1.events[0].actorDisplayName, 'Duty Manager')

    // Page 2, limit 2
    const resPage2 = await api('/api/staff/audit?page=2&limit=2', {}, managerCookie)
    assert.equal(resPage2.status, 200)
    const list2 = auditEventListResponseSchema.parse(resPage2.body)
    assert.equal(list2.events[0].action, 'test.event_3')
    assert.equal(list2.events[1].action, 'test.event_2')
  })

  test('filters audit events by action, entityType, and redacts sensitive metadata', async () => {
    // Event 1: Booking event with sensitive credentials in metadata
    await writeAuditEvent(prisma, {
      venueId: demoVenue.id,
      action: 'booking.created',
      entityType: 'Booking',
      entityId: 'booking-secret-1',
      actorStaffId: managerId,
      actorRole: 'manager',
      details: {
        customerEmail: 'secret@example.com',
        password: 'raw-password-attempt',
        passwordHash: 'secret-hash-1234567890',
        token: 'secret-jwt-token',
        nested: {
          apiKey: 'secret-api-key',
          walkInPaymentSecret: 'secret-walkin-token',
          safeField: 'hello',
        },
      },
    })

    // Event 2: LaneBlock event
    await writeAuditEvent(prisma, {
      venueId: demoVenue.id,
      action: 'lane_block.created',
      entityType: 'LaneBlock',
      entityId: 'block-1',
      details: { reason: 'cleaning' },
    })

    // Filter by entityType = 'Booking'
    const resFilter = await api(
      '/api/staff/audit?entityType=Booking',
      {},
      managerCookie,
    )
    assert.equal(resFilter.status, 200)
    const list = auditEventListResponseSchema.parse(resFilter.body)
    assert.equal(list.total, 1)
    assert.equal(list.events[0].action, 'booking.created')
    assert.equal(list.events[0].entityType, 'Booking')

    // Verify sanitization of sensitive keys
    const meta = list.events[0].details as Record<string, unknown>
    assert.equal(meta.password, '[REDACTED]')
    assert.equal(meta.passwordHash, '[REDACTED]')
    assert.equal(meta.token, '[REDACTED]')

    const nested = meta.nested as Record<string, unknown>
    assert.equal(nested.apiKey, '[REDACTED]')
    assert.equal(nested.walkInPaymentSecret, '[REDACTED]')
    assert.equal(nested.safeField, 'hello')

    // System event verification
    const resSystem = await api(
      '/api/staff/audit?entityType=LaneBlock',
      {},
      managerCookie,
    )
    assert.equal(resSystem.status, 200)
    const listSystem = auditEventListResponseSchema.parse(resSystem.body)
    assert.equal(listSystem.total, 1)
    assert.equal(listSystem.events[0].actorDisplayName, 'System')
  })
})
