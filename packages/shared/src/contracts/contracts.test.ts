import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  auditEventListResponseSchema,
  auditEventQuerySchema,
  availabilityQuerySchema,
  bookingHoldRequestSchema,
  bookingSources,
  bookingStartModes,
  bookingStatuses,
  bookingStatusSchema,
  cashPaymentResponseSchema,
  cashSettlementEligibleBookingStatuses,
  createLaneBlockRequestSchema,
  createWalkInBookingRequestSchema,
  laneBlockingBookingStatuses,
  laneBlockReasons,
  laneEffectiveStates,
  paymentDetailsSchema,
  paymentStatuses,
  paymentStatusSchema,
  reportsQuerySchema,
  simulatePaymentRequestSchema,
  staffBookingSchema,
  staffDashboardOverviewSchema,
  staffReportsResponseSchema,
  staffWalkInBookingSchema,
  staffWalkInPaymentStateSchema,
  venueSettingsSchema,
  walkInOnlinePaymentSchema,
  walkInPaymentEligibleBookingStatuses,
} from '../index.ts'
import { demoVenue } from '../venue/demoVenue.ts'

test('the demo venue configuration is valid', () => {
  const result = venueSettingsSchema.safeParse(demoVenue)

  assert.equal(result.success, true)
})

test('venue validation rejects a mismatched booking interval', () => {
  const result = venueSettingsSchema.safeParse({
    ...demoVenue,
    bookingIntervalMinutes: 40,
  })

  assert.equal(result.success, false)
})

test('availability queries reject malformed dates', () => {
  const result = availabilityQuerySchema.safeParse({ date: '10-11-2026' })

  assert.equal(result.success, false)
})

test('booking status contracts cover the full lifecycle', () => {
  assert.deepEqual(bookingStatuses, [
    'held',
    'pending_payment',
    'confirmed',
    'checked_in',
    'in_progress',
    'completed',
    'cancelled',
    'expired',
    'no_show',
  ])
  assert.deepEqual(laneBlockingBookingStatuses, [
    'held',
    'pending_payment',
    'confirmed',
    'checked_in',
    'in_progress',
  ])

  for (const status of bookingStatuses) {
    assert.equal(bookingStatusSchema.safeParse(status).success, true)
  }

  assert.equal(bookingStatusSchema.safeParse('blocked').success, false)
})

test('payment contracts cover the full payment lifecycle', () => {
  assert.deepEqual(paymentStatuses, [
    'pending',
    'succeeded',
    'failed',
    'cancelled',
    'refunded',
  ])

  for (const status of paymentStatuses) {
    assert.equal(paymentStatusSchema.safeParse(status).success, true)
  }

  assert.equal(paymentStatusSchema.safeParse('processing').success, false)
})

test('cash settlement contracts require a provider and response payment', () => {
  assert.deepEqual(cashSettlementEligibleBookingStatuses, [
    'confirmed',
    'checked_in',
    'in_progress',
    'completed',
  ])
  assert.deepEqual(
    ['unpaid', 'pending', 'paid'].map(
      (state) => staffWalkInPaymentStateSchema.safeParse(state).success,
    ),
    [true, true, true],
  )
  assert.equal(staffWalkInPaymentStateSchema.safeParse('failed').success, false)

  const payment = {
    paymentId: 'payment-1',
    bookingId: 'booking-1',
    status: 'succeeded',
    amountMinor: 250000,
    currency: 'PKR',
    provider: 'cash',
    failureReason: null,
    createdAt: '2026-11-14T10:00:00.000Z',
    updatedAt: '2026-11-14T10:00:00.000Z',
    paidAt: '2026-11-14T10:00:00.000Z',
  }

  assert.equal(paymentDetailsSchema.safeParse(payment).success, true)
  assert.equal(
    paymentDetailsSchema.safeParse({
      ...payment,
      provider: undefined,
    }).success,
    false,
  )
  assert.equal(
    cashPaymentResponseSchema.safeParse({
      bookingId: 'booking-1',
      bookingStatus: 'confirmed',
      payment,
    }).success,
    true,
  )
})

test('simulated payment requests accept only supported outcomes', () => {
  for (const outcome of ['succeed', 'fail', 'cancel']) {
    assert.equal(
      simulatePaymentRequestSchema.safeParse({ outcome }).success,
      true,
    )
  }

  assert.equal(
    simulatePaymentRequestSchema.safeParse({ outcome: 'refund' }).success,
    false,
  )
})

test('booking hold requests validate guest and shoe details', () => {
  const result = bookingHoldRequestSchema.safeParse({
    venueId: demoVenue.id,
    laneId: demoVenue.lanes[0].id,
    date: '2026-11-10',
    startTime: '2026-11-10T10:00:00+05:00',
    partySize: 4,
    customer: {
      firstName: 'Ayesha',
      lastName: 'Khan',
      email: 'ayesha@example.com',
      phone: '+92 300 1234567',
    },
    shoeSelections: [{ size: '8', quantity: 2 }],
  })

  assert.equal(result.success, true)
})

test('lane block contracts cover reasons, states, and time ranges', () => {
  assert.deepEqual(laneBlockReasons, ['cleaning', 'maintenance'])
  assert.deepEqual(laneEffectiveStates, [
    'inactive',
    'maintenance',
    'cleaning',
    'occupied',
    'available',
  ])

  const valid = createLaneBlockRequestSchema.safeParse({
    reason: 'cleaning',
    startAt: '2026-11-10T10:00:00+05:00',
    endAt: '2026-11-10T10:30:00+05:00',
    note: 'Post-match cleanup',
  })
  assert.equal(valid.success, true)

  const reversed = createLaneBlockRequestSchema.safeParse({
    reason: 'maintenance',
    startAt: '2026-11-10T10:30:00+05:00',
    endAt: '2026-11-10T10:00:00+05:00',
  })
  assert.equal(reversed.success, false)

  const invalidReason = createLaneBlockRequestSchema.safeParse({
    reason: 'repair',
    startAt: '2026-11-10T10:00:00+05:00',
    endAt: '2026-11-10T10:30:00+05:00',
  })
  assert.equal(invalidReason.success, false)
})

test('walk-in contracts distinguish online and staff-created bookings', () => {
  assert.deepEqual(bookingSources, ['online', 'walk_in'])
  assert.deepEqual(bookingStartModes, ['scheduled', 'immediate'])

  const scheduled = createWalkInBookingRequestSchema.safeParse({
    mode: 'scheduled',
    laneId: demoVenue.lanes[0].id,
    date: '2026-11-10',
    startTime: '2026-11-10T10:00:00+05:00',
    partySize: 2,
    customer: {
      firstName: 'Walk',
      lastName: 'In',
    },
    shoeSelections: [],
  })

  assert.equal(scheduled.success, true)

  const immediate = createWalkInBookingRequestSchema.safeParse({
    mode: 'immediate',
    laneId: demoVenue.lanes[0].id,
    partySize: 2,
    customer: {
      firstName: 'Walk',
      lastName: 'In',
      email: 'walk.in@example.com',
    },
    shoeSelections: [{ size: '8', quantity: 2 }],
  })

  assert.equal(immediate.success, true)

  const missingStart = createWalkInBookingRequestSchema.safeParse({
    mode: 'scheduled',
    laneId: demoVenue.lanes[0].id,
    date: '2026-11-10',
    partySize: 2,
    customer: {
      firstName: 'Walk',
      lastName: 'In',
    },
    shoeSelections: [],
  })

  assert.equal(missingStart.success, false)

  const invalidEmail = createWalkInBookingRequestSchema.safeParse({
    mode: 'immediate',
    laneId: demoVenue.lanes[0].id,
    partySize: 2,
    customer: {
      firstName: 'Walk',
      lastName: 'In',
      email: 'not-an-email',
    },
    shoeSelections: [],
  })

  assert.equal(invalidEmail.success, false)
})

test('walk-in online payment contracts minimize customer data and require staff tokens', () => {
  assert.deepEqual(walkInPaymentEligibleBookingStatuses, [
    'confirmed',
    'checked_in',
    'in_progress',
    'completed',
  ])

  const details = {
    bookingId: 'booking-1',
    status: 'confirmed',
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    timezone: demoVenue.timezone,
    lane: demoVenue.lanes[0],
    startTime: '2026-11-15T10:00:00+05:00',
    endTime: '2026-11-15T10:30:00+05:00',
    cleanupEndTime: '2026-11-15T10:35:00+05:00',
    partySize: 2,
    shoeSelections: [],
    priceBreakdown: {
      currency: demoVenue.currency,
      lineItems: [],
      laneTotalMinor: demoVenue.pricing.lanePerSessionMinor,
      shoesTotalMinor: 0,
      totalMinor: demoVenue.pricing.lanePerSessionMinor,
    },
    holdExpiresAt: null,
    createdAt: '2026-11-14T10:00:00.000Z',
    paymentState: 'unpaid',
    payment: null,
  }

  const online = walkInOnlinePaymentSchema.safeParse({
    ...details,
    customer: {
      firstName: 'Walk',
      lastName: 'In',
      email: 'walk.in@example.com',
      phone: '+92 300 1234567',
    },
  })

  assert.equal(online.success, true)

  if (online.success) {
    assert.equal('bookingId' in online.data, false)
    assert.deepEqual(online.data.customer, {
      firstName: 'Walk',
      lastName: 'In',
    })
  }

  const staffDetails = {
    ...details,
    customer: {
      firstName: 'Walk',
      lastName: 'In',
      email: null,
      phone: null,
    },
    source: 'walk_in',
    startMode: 'scheduled',
    createdByStaffId: null,
    staffNote: null,
  }

  const missingToken = staffWalkInBookingSchema.safeParse(staffDetails)
  assert.equal(missingToken.success, false)

  const withToken = staffWalkInBookingSchema.safeParse({
    ...staffDetails,
    onlinePaymentToken: 'signed-token',
  })
  assert.equal(withToken.success, true)
})

test('Phase 2F staff booking schema supports lifecycle actions and shoe states', () => {
  const parsed = staffBookingSchema.safeParse({
    bookingId: 'booking-1',
    status: 'confirmed',
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    timezone: demoVenue.timezone,
    lane: demoVenue.lanes[0],
    customer: {
      firstName: 'Jane',
      lastName: 'Doe',
      email: 'jane@example.com',
      phone: '+1 555 1234',
    },
    startTime: '2026-11-15T10:00:00+05:00',
    endTime: '2026-11-15T10:30:00+05:00',
    cleanupEndTime: '2026-11-15T10:35:00+05:00',
    actualStartAt: null,
    actualEndAt: null,
    partySize: 2,
    shoeSelections: [{ size: '8', quantity: 2 }],
    priceBreakdown: {
      currency: demoVenue.currency,
      lineItems: [],
      laneTotalMinor: demoVenue.pricing.lanePerSessionMinor,
      shoesTotalMinor: 0,
      totalMinor: demoVenue.pricing.lanePerSessionMinor,
    },
    holdExpiresAt: null,
    createdAt: '2026-11-14T10:00:00.000Z',
    source: 'online',
    startMode: 'scheduled',
    createdByStaffId: null,
    staffNote: null,
    paymentState: 'paid',
    payment: null,
    shoeState: 'reserved',
    actions: {
      canCheckIn: true,
      canStart: false,
      canComplete: false,
      canCancel: true,
      canMarkNoShow: false,
      canIssueShoes: true,
      canReturnShoes: false,
    },
  })

  assert.equal(parsed.success, true)
})

test('Phase 2G dashboard schema validates operational metrics, lane states, and revenue', () => {
  const valid = staffDashboardOverviewSchema.safeParse({
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    timezone: demoVenue.timezone,
    date: '2026-11-19',
    bookings: {
      total: 10,
      online: 6,
      walkIn: 4,
      confirmed: 3,
      checkedIn: 2,
      inProgress: 1,
      completed: 3,
      cancelled: 1,
      noShow: 0,
    },
    revenue: {
      currency: 'PKR',
      cashMinor: 10000,
      cashCount: 2,
      onlineMinor: 15000,
      onlineCount: 3,
      totalMinor: 25000,
      totalCount: 5,
    },
    lanes: demoVenue.lanes.map((lane) => ({
      ...lane,
      effectiveState: 'available',
      activeBlock: null,
      upcomingBlocks: [],
    })),
  })

  assert.equal(valid.success, true)

  // Revenue can be null for staff roles without financial permissions
  const withoutRevenue = staffDashboardOverviewSchema.safeParse({
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    timezone: demoVenue.timezone,
    date: '2026-11-19',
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
    revenue: null,
    lanes: [],
  })

  assert.equal(withoutRevenue.success, true)
})

test('Phase 2G reports schema validates date queries and multi-dimensional reports', () => {
  const validQuery = reportsQuerySchema.safeParse({
    startDate: '2026-11-01',
    endDate: '2026-11-07',
  })
  assert.equal(validQuery.success, true)

  const invalidDateQuery = reportsQuerySchema.safeParse({
    startDate: 'not-a-date',
    endDate: '2026-11-07',
  })
  assert.equal(invalidDateQuery.success, false)

  const report = staffReportsResponseSchema.safeParse({
    venueId: demoVenue.id,
    venueName: demoVenue.name,
    currency: 'PKR',
    timezone: demoVenue.timezone,
    dateRange: {
      startDate: '2026-11-01',
      endDate: '2026-11-07',
      daysCount: 7,
    },
    bookingReport: {
      totalBookings: 25,
      onlineBookings: 15,
      walkInBookings: 10,
      byStatus: {
        confirmed: 2,
        checkedIn: 1,
        inProgress: 1,
        completed: 18,
        cancelled: 2,
        noShow: 1,
      },
      cancellationCount: 2,
      noShowCount: 1,
      dailyBreakdown: [
        {
          date: '2026-11-01',
          total: 5,
          online: 3,
          walkIn: 2,
          completed: 4,
          cancelled: 1,
          noShow: 0,
        },
      ],
    },
    revenueReport: {
      currency: 'PKR',
      cashMinor: 20000,
      cashCount: 4,
      onlineMinor: 35000,
      onlineCount: 7,
      totalMinor: 55000,
      totalCount: 11,
      dailyBreakdown: [
        {
          date: '2026-11-01',
          cashMinor: 5000,
          onlineMinor: 5000,
          totalMinor: 10000,
          paymentCount: 2,
        },
      ],
    },
    operationalReport: {
      completedSessions: 18,
      cancelledSessions: 2,
      noShowSessions: 1,
      walkInVsScheduled: {
        scheduledOnline: 15,
        scheduledWalkIn: 6,
        immediateWalkIn: 4,
      },
      laneUtilization: {
        totalOperatingHours: 98,
        totalLaneCapacityMinutes: 23520,
        utilizedMinutes: 540,
        utilizationRatePercent: 2.3,
        formulaDescription: 'Played session minutes divided by total lane capacity minutes',
      },
      bowlersServed: 48,
      shoesRented: 36,
    },
  })

  assert.equal(report.success, true)
})

test('Phase 2G audit contracts validate query filters, pagination, and actor metadata', () => {
  const query = auditEventQuerySchema.parse({
    page: '2',
    limit: '25',
    startDate: '2026-11-01',
    endDate: '2026-11-07',
    action: 'booking.session_started',
    entityType: 'Booking',
  })
  assert.equal(query.page, 2)
  assert.equal(query.limit, 25)
  assert.equal(query.startDate, '2026-11-01')

  const response = auditEventListResponseSchema.safeParse({
    events: [
      {
        id: '11111111-1111-4111-8111-111111111111',
        venueId: demoVenue.id,
        actorStaffId: '22222222-2222-4222-8222-222222222222',
        actorDisplayName: 'Manager Bob',
        actorRole: 'manager',
        action: 'booking.session_started',
        entityType: 'Booking',
        entityId: '33333333-3333-4333-8333-333333333333',
        details: { laneId: 'lane-1' },
        createdAt: '2026-11-19T10:00:00.000Z',
      },
    ],
    total: 1,
    page: 1,
    limit: 25,
    totalPages: 1,
  })

  assert.equal(response.success, true)
})
