-- First-frame cover of an own-HLS version (docs/operations/VIDEO-PIPELINE.md §11): the file name inside the HLS output,
-- written by the encode worker and by scripts/ops/backfill-first-frame.ts. Additive and idempotent: a nullable column
-- without a default is a catalog-only change (brief ACCESS EXCLUSIVE lock on "VideoAsset"), no index.
ALTER TABLE "VideoAsset" ADD COLUMN IF NOT EXISTS "firstFrameFile" TEXT;
