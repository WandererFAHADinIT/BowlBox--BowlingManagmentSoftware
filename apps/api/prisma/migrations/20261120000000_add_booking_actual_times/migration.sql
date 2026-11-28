-- AlterTable
ALTER TABLE "bookings" ADD COLUMN "actualStartAt" TIMESTAMPTZ(3),
ADD COLUMN "actualEndAt" TIMESTAMPTZ(3);
