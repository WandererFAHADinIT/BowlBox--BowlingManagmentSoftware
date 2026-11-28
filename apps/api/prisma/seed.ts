import 'dotenv/config'

import { PrismaClient } from '@prisma/client'
import { demoVenue } from '@bowlbox/shared'

import { hashPassword } from '../src/auth/password.js'

const prisma = new PrismaClient()

async function seedBootstrapManager(venueId: string): Promise<void> {
  const email = process.env.STAFF_BOOTSTRAP_EMAIL?.trim().toLowerCase()
  const password = process.env.STAFF_BOOTSTRAP_PASSWORD
  const displayName =
    process.env.STAFF_BOOTSTRAP_NAME?.trim() || 'Venue Manager'

  if ((email && !password) || (!email && password)) {
    throw new Error(
      'Set both STAFF_BOOTSTRAP_EMAIL and STAFF_BOOTSTRAP_PASSWORD, or neither.',
    )
  }

  if (!email || !password) {
    const staffCount = await prisma.staffUser.count({
      where: {
        venueId,
      },
    })

    if (staffCount === 0) {
      console.warn(
        'No staff users exist. Set STAFF_BOOTSTRAP_EMAIL and STAFF_BOOTSTRAP_PASSWORD before seeding to create the first manager account.',
      )
    }

    return
  }

  if (password.length < 12) {
    throw new Error(
      'STAFF_BOOTSTRAP_PASSWORD must be at least 12 characters long.',
    )
  }

  const existing = await prisma.staffUser.findUnique({
    where: {
      email,
    },
  })

  if (existing) {
    console.log('Bootstrap manager already exists; leaving it unchanged.')
    return
  }

  const passwordHash = await hashPassword(password)

  await prisma.$transaction(async (transaction) => {
    const user = await transaction.staffUser.create({
      data: {
        venueId,
        email,
        displayName,
        passwordHash,
        role: 'manager',
      },
    })

    await transaction.auditEvent.create({
      data: {
        venueId,
        actorStaffId: null,
        actorRole: 'manager',
        action: 'staff.bootstrap',
        entityType: 'StaffUser',
        entityId: user.id,
        details: {
          source: 'seed',
        },
      },
    })
  })

  console.log('Created the bootstrap manager account.')
}

async function main(): Promise<void> {
  const venue = await prisma.venue.upsert({
    where: { id: demoVenue.id },
    update: {
      name: demoVenue.name,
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
      shoeRentalPerPairMinor: demoVenue.pricing.shoeRentalPerPairMinor,
    },
    create: {
      id: demoVenue.id,
      name: demoVenue.name,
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
      shoeRentalPerPairMinor: demoVenue.pricing.shoeRentalPerPairMinor,
    },
  })

  await prisma.$transaction([
    ...demoVenue.lanes.map((lane) =>
      prisma.lane.upsert({
        where: {
          venueId_number: {
            venueId: venue.id,
            number: lane.number,
          },
        },
        update: {
          name: lane.name,
          status: lane.status,
        },
        create: {
          id: lane.id,
          venueId: venue.id,
          number: lane.number,
          name: lane.name,
          status: lane.status,
        },
      }),
    ),
    ...demoVenue.shoeSizes.map((shoeSize) =>
      prisma.shoeInventory.upsert({
        where: {
          venueId_size: {
            venueId: venue.id,
            size: shoeSize.size,
          },
        },
        update: {
          totalQuantity: shoeSize.inStock,
        },
        create: {
          venueId: venue.id,
          size: shoeSize.size,
          totalQuantity: shoeSize.inStock,
        },
      }),
    ),
  ])

  await seedBootstrapManager(venue.id)

  console.log(
    `Seeded ${demoVenue.name} with ${demoVenue.lanes.length} lanes and ${demoVenue.shoeSizes.length} shoe sizes.`,
  )
}

main()
  .catch((error: unknown) => {
    console.error('Database seed failed.', error)
    process.exitCode = 1
  })
  .finally(async () => {
    await prisma.$disconnect()
  })
