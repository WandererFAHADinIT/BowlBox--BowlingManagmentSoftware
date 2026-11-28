-- Required for the lane overlap exclusion constraint below.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "LaneStatus" AS ENUM ('active', 'inactive', 'maintenance');

-- CreateEnum
CREATE TYPE "BookingStatus" AS ENUM ('confirmed', 'cancelled', 'completed');

-- CreateEnum
CREATE TYPE "ShoeReservationStatus" AS ENUM ('reserved', 'checked_out', 'returned', 'cancelled', 'expired');

-- CreateTable
CREATE TABLE "venues" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL,
    "openingTime" VARCHAR(5) NOT NULL,
    "closingTime" VARCHAR(5) NOT NULL,
    "playDurationMinutes" INTEGER NOT NULL,
    "cleanupDurationMinutes" INTEGER NOT NULL,
    "bookingIntervalMinutes" INTEGER NOT NULL,
    "bookingWindowDays" INTEGER NOT NULL,
    "holdDurationMinutes" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "maxBowlersPerLane" INTEGER NOT NULL,
    "lanePriceMinor" INTEGER NOT NULL,
    "shoeRentalPerPairMinor" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "venues_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "venues_opening_time_check" CHECK ("openingTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
    CONSTRAINT "venues_closing_time_check" CHECK ("closingTime" ~ '^(([01][0-9]|2[0-3]):[0-5][0-9]|24:00)$'),
    CONSTRAINT "venues_duration_check" CHECK (
        "playDurationMinutes" > 0
        AND "cleanupDurationMinutes" >= 0
        AND "bookingIntervalMinutes" = "playDurationMinutes" + "cleanupDurationMinutes"
        AND "bookingWindowDays" > 0
        AND "holdDurationMinutes" > 0
        AND "maxBowlersPerLane" > 0
    ),
    CONSTRAINT "venues_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$'),
    CONSTRAINT "venues_pricing_check" CHECK (
        "lanePriceMinor" >= 0
        AND "shoeRentalPerPairMinor" >= 0
    )
);

-- CreateTable
CREATE TABLE "lanes" (
    "id" TEXT NOT NULL,
    "venueId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "status" "LaneStatus" NOT NULL DEFAULT 'active',
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lanes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lanes_number_check" CHECK ("number" > 0)
);

-- CreateTable
CREATE TABLE "bookings" (
    "id" UUID NOT NULL,
    "venueId" TEXT NOT NULL,
    "laneId" TEXT NOT NULL,
    "firstName" TEXT NOT NULL,
    "lastName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "playEndAt" TIMESTAMPTZ(3) NOT NULL,
    "blockEndAt" TIMESTAMPTZ(3) NOT NULL,
    "partySize" INTEGER NOT NULL,
    "status" "BookingStatus" NOT NULL DEFAULT 'confirmed',
    "holdExpiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "bookings_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bookings_party_size_check" CHECK ("partySize" > 0),
    CONSTRAINT "bookings_time_check" CHECK (
        "startAt" < "playEndAt"
        AND "playEndAt" <= "blockEndAt"
    )
);

-- CreateTable
CREATE TABLE "shoe_inventories" (
    "id" UUID NOT NULL,
    "venueId" TEXT NOT NULL,
    "size" VARCHAR(8) NOT NULL,
    "totalQuantity" INTEGER NOT NULL,
    "reservedQuantity" INTEGER NOT NULL DEFAULT 0,
    "checkedOutQuantity" INTEGER NOT NULL DEFAULT 0,
    "damagedQuantity" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shoe_inventories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shoe_inventories_quantity_check" CHECK (
        "totalQuantity" >= 0
        AND "reservedQuantity" >= 0
        AND "checkedOutQuantity" >= 0
        AND "damagedQuantity" >= 0
        AND "reservedQuantity" + "checkedOutQuantity" + "damagedQuantity" <= "totalQuantity"
    )
);

-- CreateTable
CREATE TABLE "shoe_reservations" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "venueId" TEXT NOT NULL,
    "shoeSize" VARCHAR(8) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "status" "ShoeReservationStatus" NOT NULL DEFAULT 'reserved',
    "expiresAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "shoe_reservations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "shoe_reservations_quantity_check" CHECK ("quantity" > 0)
);

-- CreateIndex
CREATE INDEX "lanes_venueId_status_idx" ON "lanes"("venueId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "lanes_venueId_number_key" ON "lanes"("venueId", "number");

-- CreateIndex
CREATE INDEX "bookings_laneId_startAt_idx" ON "bookings"("laneId", "startAt");

-- CreateIndex
CREATE INDEX "bookings_laneId_status_startAt_idx" ON "bookings"("laneId", "status", "startAt");

-- CreateIndex
CREATE INDEX "bookings_venueId_startAt_idx" ON "bookings"("venueId", "startAt");

-- CreateIndex
CREATE INDEX "bookings_status_startAt_idx" ON "bookings"("status", "startAt");

-- CreateIndex
CREATE UNIQUE INDEX "shoe_inventories_venueId_size_key" ON "shoe_inventories"("venueId", "size");

-- CreateIndex
CREATE INDEX "shoe_reservations_bookingId_idx" ON "shoe_reservations"("bookingId");

-- CreateIndex
CREATE INDEX "shoe_reservations_venueId_shoeSize_status_idx" ON "shoe_reservations"("venueId", "shoeSize", "status");

-- AddForeignKey
ALTER TABLE "lanes" ADD CONSTRAINT "lanes_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_laneId_fkey" FOREIGN KEY ("laneId") REFERENCES "lanes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shoe_inventories" ADD CONSTRAINT "shoe_inventories_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "venues"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shoe_reservations" ADD CONSTRAINT "shoe_reservations_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "bookings"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shoe_reservations" ADD CONSTRAINT "shoe_reservations_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Confirmed bookings on the same lane may not overlap. The range is half-open
-- [startAt, blockEndAt), so a cleanup ending exactly when the next booking
-- starts is allowed. Cancelled and completed bookings do not block new ones.
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_lane_no_overlap" EXCLUDE USING gist (
    "laneId" WITH =,
    tstzrange("startAt", "blockEndAt", '[)') WITH &&
) WHERE ("status" = 'confirmed');
