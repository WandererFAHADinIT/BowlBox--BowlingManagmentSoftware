-- CreateEnum
CREATE TYPE "LaneBlockReason" AS ENUM ('cleaning', 'maintenance');

-- CreateTable
CREATE TABLE "lane_blocks" (
    "id" UUID NOT NULL,
    "venueId" TEXT NOT NULL,
    "laneId" TEXT NOT NULL,
    "reason" "LaneBlockReason" NOT NULL,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "endAt" TIMESTAMPTZ(3) NOT NULL,
    "note" VARCHAR(500),
    "createdByStaffId" UUID NOT NULL,
    "endedByStaffId" UUID,
    "endedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "lane_blocks_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "lane_blocks_time_range_check" CHECK ("endAt" > "startAt")
);

-- CreateIndex
CREATE INDEX "lane_blocks_laneId_startAt_idx" ON "lane_blocks"("laneId", "startAt");

-- CreateIndex
CREATE INDEX "lane_blocks_laneId_endedAt_startAt_endAt_idx" ON "lane_blocks"("laneId", "endedAt", "startAt", "endAt");

-- CreateIndex
CREATE INDEX "lane_blocks_venueId_startAt_idx" ON "lane_blocks"("venueId", "startAt");

-- AddForeignKey
ALTER TABLE "lane_blocks" ADD CONSTRAINT "lane_blocks_venueId_fkey" FOREIGN KEY ("venueId") REFERENCES "venues"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lane_blocks" ADD CONSTRAINT "lane_blocks_laneId_fkey" FOREIGN KEY ("laneId") REFERENCES "lanes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lane_blocks" ADD CONSTRAINT "lane_blocks_createdByStaffId_fkey" FOREIGN KEY ("createdByStaffId") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lane_blocks" ADD CONSTRAINT "lane_blocks_endedByStaffId_fkey" FOREIGN KEY ("endedByStaffId") REFERENCES "staff_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
