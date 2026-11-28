-- Add the full booking lifecycle. Existing rows keep their current statuses.
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'held' BEFORE 'confirmed';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'pending_payment' BEFORE 'confirmed';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'checked_in' AFTER 'confirmed';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'in_progress' AFTER 'checked_in';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'expired' AFTER 'cancelled';
ALTER TYPE "BookingStatus" ADD VALUE IF NOT EXISTS 'no_show' AFTER 'expired';
