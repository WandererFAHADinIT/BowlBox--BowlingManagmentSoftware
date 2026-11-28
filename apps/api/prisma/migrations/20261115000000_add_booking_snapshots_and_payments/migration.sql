ALTER TABLE "bookings"
ADD COLUMN "snapshotCurrency" VARCHAR(3),
ADD COLUMN "snapshotLanePriceMinor" INTEGER,
ADD COLUMN "snapshotLaneSubtotalMinor" INTEGER,
ADD COLUMN "snapshotShoeRentalUnitPriceMinor" INTEGER,
ADD COLUMN "snapshotShoeRentalQuantity" INTEGER,
ADD COLUMN "snapshotShoeRentalSubtotalMinor" INTEGER,
ADD COLUMN "snapshotTotalMinor" INTEGER;

-- Preserve existing bookings by capturing their current venue price and shoe
-- selections. New bookings capture this data atomically during creation.
-- BEGIN_BOOKING_SNAPSHOT_BACKFILL
UPDATE "bookings" AS b
SET
    "snapshotCurrency" = v."currency",
    "snapshotLanePriceMinor" = v."lanePriceMinor",
    "snapshotLaneSubtotalMinor" = v."lanePriceMinor",
    "snapshotShoeRentalUnitPriceMinor" = v."shoeRentalPerPairMinor",
    "snapshotShoeRentalQuantity" = COALESCE(
        (
            SELECT SUM(sr."quantity")
            FROM "shoe_reservations" AS sr
            WHERE sr."bookingId" = b."id"
        ),
        0
    ),
    "snapshotShoeRentalSubtotalMinor" = COALESCE(
        (
            SELECT SUM(sr."quantity")
            FROM "shoe_reservations" AS sr
            WHERE sr."bookingId" = b."id"
        ),
        0
    ) * v."shoeRentalPerPairMinor",
    "snapshotTotalMinor" = v."lanePriceMinor" + COALESCE(
        (
            SELECT SUM(sr."quantity")
            FROM "shoe_reservations" AS sr
            WHERE sr."bookingId" = b."id"
        ),
        0
    ) * v."shoeRentalPerPairMinor"
FROM "venues" AS v
WHERE b."venueId" = v."id";
-- END_BOOKING_SNAPSHOT_BACKFILL

ALTER TABLE "bookings"
ALTER COLUMN "snapshotCurrency" SET NOT NULL,
ALTER COLUMN "snapshotLanePriceMinor" SET NOT NULL,
ALTER COLUMN "snapshotLaneSubtotalMinor" SET NOT NULL,
ALTER COLUMN "snapshotShoeRentalUnitPriceMinor" SET NOT NULL,
ALTER COLUMN "snapshotShoeRentalQuantity" SET NOT NULL,
ALTER COLUMN "snapshotShoeRentalSubtotalMinor" SET NOT NULL,
ALTER COLUMN "snapshotTotalMinor" SET NOT NULL;

ALTER TABLE "bookings"
ADD CONSTRAINT "bookings_snapshot_amounts_check" CHECK (
    "snapshotLanePriceMinor" >= 0
    AND "snapshotLaneSubtotalMinor" >= 0
    AND "snapshotShoeRentalUnitPriceMinor" >= 0
    AND "snapshotShoeRentalQuantity" >= 0
    AND "snapshotShoeRentalSubtotalMinor" >= 0
    AND "snapshotTotalMinor" = "snapshotLaneSubtotalMinor" + "snapshotShoeRentalSubtotalMinor"
),
ADD CONSTRAINT "bookings_snapshot_shoe_subtotal_check" CHECK (
    "snapshotShoeRentalSubtotalMinor" = "snapshotShoeRentalQuantity" * "snapshotShoeRentalUnitPriceMinor"
),
ADD CONSTRAINT "bookings_snapshot_currency_check" CHECK (
    "snapshotCurrency" ~ '^[A-Z]{3}$'
);

CREATE TYPE "PaymentStatus" AS ENUM (
    'pending',
    'succeeded',
    'failed',
    'cancelled',
    'refunded'
);

CREATE TABLE "payments" (
    "id" UUID NOT NULL,
    "bookingId" UUID NOT NULL,
    "amountMinor" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'pending',
    "provider" TEXT NOT NULL,
    "providerReference" TEXT NOT NULL,
    "failureReason" TEXT,
    "paidAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payments_providerReference_key"
ON "payments"("providerReference");

CREATE INDEX "payments_bookingId_status_idx"
ON "payments"("bookingId", "status");

CREATE INDEX "payments_status_idx"
ON "payments"("status");

CREATE UNIQUE INDEX "payments_one_pending_per_booking_idx"
ON "payments"("bookingId")
WHERE "status" = 'pending';

CREATE UNIQUE INDEX "payments_one_succeeded_per_booking_idx"
ON "payments"("bookingId")
WHERE "status" = 'succeeded';

ALTER TABLE "payments"
ADD CONSTRAINT "payments_bookingId_fkey"
FOREIGN KEY ("bookingId") REFERENCES "bookings"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "payments"
ADD CONSTRAINT "payments_amount_check" CHECK ("amountMinor" >= 0),
ADD CONSTRAINT "payments_currency_check" CHECK ("currency" ~ '^[A-Z]{3}$');
