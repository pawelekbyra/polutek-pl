-- DP02 / K26: deferred deletion of a channel owner's account and purge of deleted channels after the grace period.
-- Additive and idempotent: nullable columns without a default are a catalog-only change (brief ACCESS EXCLUSIVE lock
-- on "User" and "Creator"), no backfill, no index (both tables are small; the cron reads them once a day).
ALTER TABLE "User"
  ADD COLUMN IF NOT EXISTS "deletionRequestedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "deletionScheduledAt" TIMESTAMP(3);

ALTER TABLE "Creator"
  ADD COLUMN IF NOT EXISTS "ownerDeletionSnapshot" JSONB,
  ADD COLUMN IF NOT EXISTS "purgedAt" TIMESTAMP(3);
