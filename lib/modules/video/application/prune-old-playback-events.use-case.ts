import { logger } from "@/lib/logger";
import { AppContext } from "@/lib/modules/shared/app-context";
import { UseCaseResult, ok } from "@/lib/modules/shared/result";

/**
 * VideoPlaybackEvent gets one row per viewer per minute of watching (heartbeats, errors) and nothing ever
 * removed them (cost audit 2026-12-20, 1-wydajnosc-i-koszty.md B1/B7). Aggregates that matter live elsewhere
 * (Video.views, VideoPlaybackSession.countedAsView), so raw events older than this carry no downstream value.
 */
export const PLAYBACK_EVENT_RETENTION_DAYS = 90;
/** Rows per DELETE; keeps every statement and its WAL burst small. */
export const PLAYBACK_EVENT_PRUNE_BATCH_SIZE = 5_000;
/** Upper bound per run (cron is daily): 40 x 5 000 = 200 000 rows, so a first run over a big backlog stays short. */
export const PLAYBACK_EVENT_PRUNE_MAX_BATCHES = 40;

export type PruneOldPlaybackEventsInput = {
  /**
   * Destructive, therefore opt-in: anything but an explicit `dryRun: false` only counts and logs what WOULD be deleted.
   * The cron route passes `false` only for `?apply=1` (and no `?dryRun=1`).
   */
  dryRun?: boolean;
  olderThanDays?: number;
  batchSize?: number;
  maxBatches?: number;
};

export type PruneOldPlaybackEventsOutput = {
  dryRun: boolean;
  /** Dry run: number of rows that would be deleted. Live: rows deleted in this run. */
  matched: number;
  deleted: number;
  batches: number;
  /** True when the batch cap stopped the run; the next run continues. */
  hasMore: boolean;
  cutoff: Date;
};

export async function pruneOldPlaybackEvents(
  input: PruneOldPlaybackEventsInput,
  ctx: AppContext
): Promise<UseCaseResult<PruneOldPlaybackEventsOutput, never>> {
  const dryRun = input.dryRun !== false;
  const olderThanDays = input.olderThanDays ?? PLAYBACK_EVENT_RETENTION_DAYS;
  const batchSize = input.batchSize ?? PLAYBACK_EVENT_PRUNE_BATCH_SIZE;
  const maxBatches = input.maxBatches ?? PLAYBACK_EVENT_PRUNE_MAX_BATCHES;
  const cutoff = new Date(ctx.now().getTime() - olderThanDays * 24 * 60 * 60 * 1000);
  // Range predicate on the indexed createdAt column (@@index([createdAt])).
  const where = { createdAt: { lt: cutoff } };

  if (dryRun) {
    const matched = await ctx.prisma.videoPlaybackEvent.count({ where });
    logger.info("[cron] prune-playback-events DRY RUN: nothing deleted", { wouldDelete: matched, olderThanDays, cutoff: cutoff.toISOString() });
    return ok({ dryRun: true, matched, deleted: 0, batches: 0, hasMore: false, cutoff });
  }

  let deleted = 0;
  let batches = 0;
  let hasMore = false;
  while (batches < maxBatches) {
    // Oldest first, ids only: an index range scan, then a primary-key delete (no long-running big DELETE).
    const rows = await ctx.prisma.videoPlaybackEvent.findMany({
      where,
      select: { id: true },
      orderBy: { createdAt: "asc" },
      take: batchSize,
    });
    if (rows.length === 0) break;
    const result = await ctx.prisma.videoPlaybackEvent.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    deleted += result.count;
    batches += 1;
    if (rows.length < batchSize) break;
    if (batches === maxBatches) hasMore = true;
  }

  logger.info("[cron] prune-playback-events", { deleted, batches, hasMore, olderThanDays, cutoff: cutoff.toISOString() });
  return ok({ dryRun: false, matched: deleted, deleted, batches, hasMore, cutoff });
}
