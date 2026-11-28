-- Terminal statuses must not block a lane. Holds block a lane until they are
-- expired by the worker or by a lazy expiry check.
ALTER TABLE "bookings" DROP CONSTRAINT IF EXISTS "bookings_lane_no_overlap";

ALTER TABLE "bookings" ADD CONSTRAINT "bookings_lane_no_overlap" EXCLUDE USING gist (
    "laneId" WITH =,
    tstzrange("startAt", "blockEndAt", '[)') WITH &&
) WHERE (
    "status" IN ('held', 'pending_payment', 'confirmed', 'checked_in', 'in_progress')
);

CREATE INDEX "bookings_status_holdExpiresAt_idx"
ON "bookings"("status", "holdExpiresAt");
