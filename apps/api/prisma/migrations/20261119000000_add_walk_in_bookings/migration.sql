-- CreateEnum
CREATE TYPE "BookingSource" AS ENUM ('online', 'walk_in');

-- CreateEnum
CREATE TYPE "BookingStartMode" AS ENUM ('scheduled', 'immediate');

-- AlterTable
ALTER TABLE "bookings" ADD COLUMN     "createdByStaffId" UUID,
ADD COLUMN     "source" "BookingSource" NOT NULL DEFAULT 'online',
ADD COLUMN     "staffNote" VARCHAR(500),
ADD COLUMN     "startMode" "BookingStartMode" NOT NULL DEFAULT 'scheduled',
ALTER COLUMN "email" DROP NOT NULL,
ALTER COLUMN "phone" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "bookings_venueId_source_createdAt_idx" ON "bookings"("venueId", "source", "createdAt");

-- CreateIndex
CREATE INDEX "bookings_createdByStaffId_idx" ON "bookings"("createdByStaffId");

-- AddForeignKey
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_createdByStaffId_fkey" FOREIGN KEY ("createdByStaffId") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddCheckConstraint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_online_customer_check" CHECK (
    "source" <> 'online' OR ("email" IS NOT NULL AND "phone" IS NOT NULL)
),
ADD CONSTRAINT "bookings_walk_in_creator_check" CHECK (
    "source" <> 'walk_in' OR "createdByStaffId" IS NOT NULL
),
ADD CONSTRAINT "bookings_immediate_source_check" CHECK (
    "startMode" <> 'immediate' OR "source" = 'walk_in'
);

