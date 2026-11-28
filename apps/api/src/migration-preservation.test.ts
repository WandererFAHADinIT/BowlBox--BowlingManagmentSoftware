import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { after, test } from 'node:test'

import {
  demoVenue,
  generateBookingStartTimes,
} from '@bowlbox/shared'

import { prisma } from './db/prisma.js'
import { addCalendarDays, getVenueToday } from './services/booking-schedule.js'

const migrationPath = new URL(
  '../prisma/migrations/20261115000000_add_booking_snapshots_and_payments/migration.sql',
  import.meta.url,
)

after(async () => {
  await prisma.$disconnect()
})

test('the snapshot migration backfills legacy bookings from stored data', async () => {
  const migrationSql = await readFile(migrationPath, 'utf8')
  const backfillMatch = migrationSql.match(
    /-- BEGIN_BOOKING_SNAPSHOT_BACKFILL([\s\S]*?)-- END_BOOKING_SNAPSHOT_BACKFILL/,
  )

  assert.ok(backfillMatch, 'The migration backfill markers must exist.')
  const backfillSql = backfillMatch[1].trim().replace(/;$/, '')

  await prisma.booking.deleteMany({
    where: {
      venueId: demoVenue.id,
    },
  })

  const testDate = addCalendarDays(getVenueToday(demoVenue), 1)
  const start = generateBookingStartTimes(testDate, demoVenue)[0]
  const rollback = new Error('rollback migration preservation test')
  let legacyBookingId = ''

  await assert.rejects(
    prisma.$transaction(
      async (transaction) => {
        await transaction.$executeRawUnsafe(`
          ALTER TABLE "bookings"
          ALTER COLUMN "snapshotCurrency" DROP NOT NULL,
          ALTER COLUMN "snapshotLanePriceMinor" DROP NOT NULL,
          ALTER COLUMN "snapshotLaneSubtotalMinor" DROP NOT NULL,
          ALTER COLUMN "snapshotShoeRentalUnitPriceMinor" DROP NOT NULL,
          ALTER COLUMN "snapshotShoeRentalQuantity" DROP NOT NULL,
          ALTER COLUMN "snapshotShoeRentalSubtotalMinor" DROP NOT NULL,
          ALTER COLUMN "snapshotTotalMinor" DROP NOT NULL
        `)

        await transaction.venue.update({
          where: {
            id: demoVenue.id,
          },
          data: {
            lanePriceMinor: 300_000,
            shoeRentalPerPairMinor: 40_000,
          },
        })

        const booking = await transaction.booking.create({
          data: {
            venueId: demoVenue.id,
            laneId: demoVenue.lanes[0].id,
            firstName: 'Legacy',
            lastName: 'Booking',
            email: 'legacy.booking@example.com',
            phone: '+92 300 1234567',
            startAt: new Date(start.startTime),
            playEndAt: new Date(start.endTime),
            blockEndAt: new Date(start.cleanupEndTime),
            partySize: 2,
            status: 'confirmed',
            snapshotCurrency: 'PKR',
            snapshotLanePriceMinor: 1,
            snapshotLaneSubtotalMinor: 1,
            snapshotShoeRentalUnitPriceMinor: 1,
            snapshotShoeRentalQuantity: 0,
            snapshotShoeRentalSubtotalMinor: 0,
            snapshotTotalMinor: 1,
          },
        })

        legacyBookingId = booking.id

        await transaction.$executeRaw`
          UPDATE "bookings"
          SET
            "snapshotCurrency" = NULL,
            "snapshotLanePriceMinor" = NULL,
            "snapshotLaneSubtotalMinor" = NULL,
            "snapshotShoeRentalUnitPriceMinor" = NULL,
            "snapshotShoeRentalQuantity" = NULL,
            "snapshotShoeRentalSubtotalMinor" = NULL,
            "snapshotTotalMinor" = NULL
          WHERE "id" = ${booking.id}::uuid
        `

        await transaction.shoeReservation.create({
          data: {
            bookingId: booking.id,
            venueId: demoVenue.id,
            shoeSize: '8',
            quantity: 2,
            status: 'reserved',
          },
        })

        await transaction.$executeRawUnsafe(backfillSql)

        const migrated = await transaction.booking.findUniqueOrThrow({
          where: {
            id: booking.id,
          },
        })

        assert.equal(migrated.snapshotCurrency, 'PKR')
        assert.equal(migrated.snapshotLanePriceMinor, 300_000)
        assert.equal(migrated.snapshotLaneSubtotalMinor, 300_000)
        assert.equal(migrated.snapshotShoeRentalUnitPriceMinor, 40_000)
        assert.equal(migrated.snapshotShoeRentalQuantity, 2)
        assert.equal(migrated.snapshotShoeRentalSubtotalMinor, 80_000)
        assert.equal(migrated.snapshotTotalMinor, 380_000)

        throw rollback
      },
      {
        timeout: 15_000,
      },
    ),
    (error) => error === rollback,
  )

  assert.equal(
    await prisma.booking.count({
      where: {
        id: legacyBookingId,
      },
    }),
    0,
  )

  const venue = await prisma.venue.findUniqueOrThrow({
    where: {
      id: demoVenue.id,
    },
  })

  assert.equal(venue.lanePriceMinor, demoVenue.pricing.lanePerSessionMinor)
  assert.equal(
    venue.shoeRentalPerPairMinor,
    demoVenue.pricing.shoeRentalPerPairMinor,
  )
})
