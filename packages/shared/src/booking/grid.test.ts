import assert from 'node:assert/strict'
import { test } from 'node:test'

import { demoVenue } from '../venue/demoVenue.ts'
import { generateBookingStartTimes } from './grid.ts'

test('demo venue generates the full daily grid', () => {
  const starts = generateBookingStartTimes('2026-11-10', demoVenue)

  assert.equal(starts.length, 24)
  assert.equal(starts[0].minutesFromMidnight, 10 * 60)
  assert.equal(starts[0].startTime, '2026-11-10T10:00:00+05:00')
  assert.equal(starts[0].endTime, '2026-11-10T10:30:00+05:00')
  assert.equal(starts[0].cleanupEndTime, '2026-11-10T10:35:00+05:00')
})

test('every start is one booking interval apart', () => {
  const starts = generateBookingStartTimes('2026-11-10', demoVenue)

  for (let index = 1; index < starts.length; index += 1) {
    const difference =
      starts[index].minutesFromMidnight - starts[index - 1].minutesFromMidnight

    assert.equal(difference, demoVenue.bookingIntervalMinutes)
  }
})

test('last start is 23:25 and cleanup ends at midnight', () => {
  const starts = generateBookingStartTimes('2026-11-10', demoVenue)
  const lastStart = starts[starts.length - 1]

  assert.equal(lastStart.minutesFromMidnight, 23 * 60 + 25)
  assert.equal(lastStart.startTime, '2026-11-10T23:25:00+05:00')
  assert.equal(lastStart.endTime, '2026-11-10T23:55:00+05:00')
  assert.equal(lastStart.cleanupEndTime, '2026-11-11T00:00:00+05:00')
})

test('Asia/Karachi wall-clock times convert to the correct UTC instant', () => {
  const starts = generateBookingStartTimes('2026-11-10', demoVenue)

  assert.equal(new Date(starts[0].startTime).toISOString(), '2026-11-10T05:00:00.000Z')
})

test('the grid rolls over correctly at the end of the year', () => {
  const starts = generateBookingStartTimes('2026-12-31', demoVenue)
  const lastStart = starts[starts.length - 1]

  assert.equal(lastStart.cleanupEndTime, '2027-01-01T00:00:00+05:00')
})

test('a single interval can fit before closing', () => {
  const shortVenue = {
    ...demoVenue,
    openingTime: '10:00',
    closingTime: '10:35',
  }

  const starts = generateBookingStartTimes('2026-11-10', shortVenue)

  assert.equal(starts.length, 1)
  assert.equal(starts[0].cleanupEndTime, '2026-11-10T10:35:00+05:00')
})

test('no starts are generated when the venue is too short for one interval', () => {
  const shortVenue = {
    ...demoVenue,
    openingTime: '10:00',
    closingTime: '10:00',
  }

  const starts = generateBookingStartTimes('2026-11-10', shortVenue)

  assert.deepEqual(starts, [])
})

test('invalid calendar dates are rejected', () => {
  assert.throws(() => generateBookingStartTimes('2026-02-31', demoVenue))
  assert.throws(() => generateBookingStartTimes('not-a-date', demoVenue))
})
