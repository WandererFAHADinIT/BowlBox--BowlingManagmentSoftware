import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createStaffUserRequestSchema,
  permissionsForRole,
  roleHasPermission,
  staffRoles,
  updateStaffUserRequestSchema,
} from '../index.ts'

test('staff roles expose explicit permission sets', () => {
  assert.deepEqual(staffRoles, ['manager', 'receptionist', 'staff'])
  assert.equal(roleHasPermission('manager', 'staff.manage'), true)
  assert.equal(roleHasPermission('manager', 'audit.view'), true)
  assert.equal(roleHasPermission('manager', 'lanes.manage'), true)
  assert.equal(roleHasPermission('receptionist', 'payments.cash'), true)
  assert.equal(roleHasPermission('receptionist', 'staff.manage'), false)
  assert.equal(roleHasPermission('receptionist', 'audit.view'), false)
  assert.equal(roleHasPermission('receptionist', 'lanes.view'), true)
  assert.equal(roleHasPermission('receptionist', 'lanes.manage'), false)
  assert.equal(roleHasPermission('staff', 'bookings.transition'), true)
  assert.equal(roleHasPermission('staff', 'bookings.manage'), false)
  assert.equal(roleHasPermission('staff', 'lanes.view'), true)
  assert.equal(roleHasPermission('staff', 'lanes.manage'), false)
  assert.equal(permissionsForRole('manager').length, 10)
})

test('staff user requests enforce roles and password policy', () => {
  assert.equal(
    createStaffUserRequestSchema.safeParse({
      email: 'manager@example.com',
      displayName: 'Duty Manager',
      role: 'manager',
      password: 'correct horse battery',
    }).success,
    true,
  )

  assert.equal(
    createStaffUserRequestSchema.safeParse({
      email: 'manager@example.com',
      displayName: 'Duty Manager',
      role: 'owner',
      password: 'correct horse battery',
    }).success,
    false,
  )

  assert.equal(
    createStaffUserRequestSchema.safeParse({
      email: 'manager@example.com',
      displayName: 'Duty Manager',
      role: 'manager',
      password: 'too-short',
    }).success,
    false,
  )
})

test('staff user updates require at least one field', () => {
  assert.equal(updateStaffUserRequestSchema.safeParse({}).success, false)
  assert.equal(
    updateStaffUserRequestSchema.safeParse({ active: false }).success,
    true,
  )
})
