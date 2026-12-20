import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  pruneOldPlaybackEvents,
  PLAYBACK_EVENT_RETENTION_DAYS,
} from '@/lib/modules/video/application/prune-old-playback-events.use-case';
import { AppContext } from '@/lib/modules/shared/app-context';
import { Actor } from '@/lib/modules/shared/actor';

describe('pruneOldPlaybackEvents', () => {
  const now = new Date('2026-12-20T00:00:00.000Z');
  const cutoff = new Date(now.getTime() - PLAYBACK_EVENT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
  const count = vi.fn();
  const findMany = vi.fn();
  const deleteMany = vi.fn();
  let ctx: AppContext;

  beforeEach(() => {
    vi.clearAllMocks();
    ctx = {
      actor: { type: 'system', reason: 'test' } as Actor,
      db: { read: {} as any },
      prisma: { videoPlaybackEvent: { count, findMany, deleteMany } } as any,
      now: () => now,
    } as unknown as AppContext;
  });

  const ids = (n: number, from = 0) => Array.from({ length: n }, (_, i) => ({ id: `e${from + i}` }));

  it('is a dry run by default: counts, deletes nothing', async () => {
    count.mockResolvedValue(123);
    const result = await pruneOldPlaybackEvents({}, ctx);
    expect(count).toHaveBeenCalledWith({ where: { createdAt: { lt: cutoff } } });
    expect(findMany).not.toHaveBeenCalled();
    expect(deleteMany).not.toHaveBeenCalled();
    expect(result.ok && result.data).toMatchObject({ dryRun: true, matched: 123, deleted: 0, cutoff });
  });

  it('anything but an explicit dryRun:false stays a dry run', async () => {
    count.mockResolvedValue(0);
    await pruneOldPlaybackEvents({ dryRun: undefined }, ctx);
    await pruneOldPlaybackEvents({ dryRun: true }, ctx);
    expect(deleteMany).not.toHaveBeenCalled();
  });

  it('deletes in batches by id, oldest first, using the indexed createdAt range', async () => {
    findMany.mockResolvedValueOnce(ids(3)).mockResolvedValueOnce(ids(3, 3)).mockResolvedValueOnce(ids(1, 6));
    deleteMany.mockImplementation(async ({ where }) => ({ count: where.id.in.length }));
    const result = await pruneOldPlaybackEvents({ dryRun: false, batchSize: 3 }, ctx);
    expect(findMany).toHaveBeenCalledWith({ where: { createdAt: { lt: cutoff } }, select: { id: true }, orderBy: { createdAt: 'asc' }, take: 3 });
    expect(deleteMany).toHaveBeenNthCalledWith(1, { where: { id: { in: ['e0', 'e1', 'e2'] } } });
    expect(result.ok && result.data).toMatchObject({ dryRun: false, deleted: 7, batches: 3, hasMore: false });
  });

  it('stops at maxBatches and reports hasMore', async () => {
    findMany.mockResolvedValue(ids(2));
    deleteMany.mockResolvedValue({ count: 2 });
    const result = await pruneOldPlaybackEvents({ dryRun: false, batchSize: 2, maxBatches: 2 }, ctx);
    expect(deleteMany).toHaveBeenCalledTimes(2);
    expect(result.ok && result.data).toMatchObject({ deleted: 4, batches: 2, hasMore: true });
  });

  it('does nothing when no rows are old enough', async () => {
    findMany.mockResolvedValue([]);
    const result = await pruneOldPlaybackEvents({ dryRun: false }, ctx);
    expect(deleteMany).not.toHaveBeenCalled();
    expect(result.ok && result.data).toMatchObject({ deleted: 0, batches: 0, hasMore: false });
  });
});
