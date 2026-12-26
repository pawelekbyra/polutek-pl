import { beforeEach, describe, expect, it, vi } from 'vitest';
import { bearer, cronRequest, describeCronAuth } from '../../helpers/cron-auth';

// The six cron routes that had no test at all. Each route: authorization (shared helper), happy path, error path.
// The modules behind the routes have their own tests; here only the route's contract is checked.
const m = vi.hoisted(() => ({
  runBroadcastQueue: vi.fn(),
  notifyDuePremieres: vi.fn(),
  runNewVideoFanOutJobs: vi.fn(),
  runStorageCleanupJobs: vi.fn(),
  runModerationDigest: vi.fn(),
  purgeExpiredDeletions: vi.fn(),
  abandonStaleOriginalUploads: vi.fn(),
  sweepRoutelessReadyAssets: vi.fn(),
  reconcilePublicThumbnails: vi.fn(),
  createAppContext: vi.fn(),
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

vi.mock('@/lib/logger', () => ({ logger: m.logger }));
vi.mock('@/lib/modules/shared/app-context', () => ({ createAppContext: m.createAppContext }));
vi.mock('@/lib/modules/email', () => ({ runBroadcastQueue: m.runBroadcastQueue }));
vi.mock('@/lib/modules/notifications', () => ({ notifyDuePremieres: m.notifyDuePremieres, runNewVideoFanOutJobs: m.runNewVideoFanOutJobs, runModerationDigest: m.runModerationDigest }));
vi.mock('@/lib/modules/admin-content', () => ({ runStorageCleanupJobs: m.runStorageCleanupJobs }));
vi.mock('@/lib/modules/account-lifecycle', () => ({ purgeExpiredDeletions: m.purgeExpiredDeletions }));
vi.mock('@/lib/modules/video-pipeline', () => ({ abandonStaleOriginalUploads: m.abandonStaleOriginalUploads, sweepRoutelessReadyAssets: m.sweepRoutelessReadyAssets }));
vi.mock('@/lib/modules/video', () => ({ reconcilePublicThumbnails: m.reconcilePublicThumbnails }));

import { GET as sendBroadcasts } from '@/app/api/cron/send-broadcasts/route';
import { GET as premiereNotifications } from '@/app/api/cron/premiere-notifications/route';
import { GET as purgeExpiredDeletionsRoute } from '@/app/api/cron/purge-expired-deletions/route';
import { GET as abandonStaleOriginals } from '@/app/api/cron/abandon-stale-originals/route';
import { GET as sweepRoutelessAssets } from '@/app/api/cron/sweep-routeless-assets/route';
import { GET as syncPublicThumbnails } from '@/app/api/cron/sync-public-thumbnails/route';

const SYSTEM_CTX = { actor: { type: 'system', reason: 'ctx' } };

beforeEach(() => {
  vi.resetAllMocks();
  m.createAppContext.mockImplementation((actor: unknown) => ({ ...SYSTEM_CTX, actor }));
});

describe('GET /api/cron/send-broadcasts', () => {
  const path = '/api/cron/send-broadcasts';
  describeCronAuth({ path, handler: sendBroadcasts, sideEffects: () => [m.runBroadcastQueue] });

  it('runs one queue pass and returns its result; logs only when a broadcast was worked on', async () => {
    m.runBroadcastQueue.mockResolvedValueOnce({ broadcastId: 'b1', sent: 3 });
    const res = await sendBroadcasts(cronRequest(path, bearer()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ broadcastId: 'b1', sent: 3 });
    expect(m.logger.info).toHaveBeenCalledTimes(1);

    m.logger.info.mockClear();
    m.runBroadcastQueue.mockResolvedValueOnce({ broadcastId: null });
    expect((await sendBroadcasts(cronRequest(path, bearer()))).status).toBe(200);
    expect(m.logger.info).not.toHaveBeenCalled();
  });

  it('answers 500 without leaking the error message when the queue throws', async () => {
    m.runBroadcastQueue.mockRejectedValueOnce(new Error('connect ECONNREFUSED 10.0.0.5:5432'));
    const res = await sendBroadcasts(cronRequest(path, bearer()));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('ECONNREFUSED');
    expect(m.logger.error).toHaveBeenCalled();
  });
});

describe('GET /api/cron/premiere-notifications', () => {
  const path = '/api/cron/premiere-notifications';
  describeCronAuth({
    path,
    handler: premiereNotifications,
    sideEffects: () => [m.notifyDuePremieres, m.runNewVideoFanOutJobs, m.runStorageCleanupJobs, m.runModerationDigest],
  });

  it('queues due premieres, then runs the fan-out and storage cleanup jobs, and merges the three results', async () => {
    m.notifyDuePremieres.mockResolvedValueOnce({ queued: 2 });
    m.runNewVideoFanOutJobs.mockResolvedValueOnce({ processed: 1 });
    m.runStorageCleanupJobs.mockResolvedValueOnce({ cleaned: 4 });
    // The owner's mail is an extra: when it fails, the rest of the tick still counts.
    m.runModerationDigest.mockRejectedValueOnce(new Error('mail down'));
    const res = await premiereNotifications(cronRequest(path, bearer()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ queued: 2, fanOut: { processed: 1 }, cleanup: { cleaned: 4 }, moderation: null });
    expect(m.notifyDuePremieres).toHaveBeenCalledWith({ batchSize: 50 });
  });

  it('stops at the first failing stage and answers a generic 500', async () => {
    m.notifyDuePremieres.mockResolvedValueOnce({ queued: 0 });
    m.runNewVideoFanOutJobs.mockRejectedValueOnce(new Error('relation "DurableJob" does not exist'));
    const res = await premiereNotifications(cronRequest(path, bearer()));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
    expect(m.runStorageCleanupJobs).not.toHaveBeenCalled();
  });
});

/** The three routes with the same shape: system actor -> use case ({ dryRun }) -> Result -> 200 data / 500. */
describe.each([
  ['purge-expired-deletions', purgeExpiredDeletionsRoute, m.purgeExpiredDeletions],
  ['abandon-stale-originals', abandonStaleOriginals, m.abandonStaleOriginalUploads],
  ['sweep-routeless-assets', sweepRoutelessAssets, m.sweepRoutelessReadyAssets],
] as const)('GET /api/cron/%s', (name, handler, useCase) => {
  const path = `/api/cron/${name}`;
  describeCronAuth({ path, handler, sideEffects: () => [useCase, m.createAppContext] });

  it('runs the use case as the system actor and returns its data', async () => {
    useCase.mockResolvedValueOnce({ ok: true, data: { processed: 5 } });
    const res = await handler(cronRequest(path, bearer()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ processed: 5 });
    expect(m.createAppContext).toHaveBeenCalledWith({ actor: { type: 'system', reason: `${name}-cron` } });
    expect(useCase).toHaveBeenCalledWith({ dryRun: false }, expect.anything());
  });

  it('passes ?dryRun=1 through, and only the exact value 1 counts', async () => {
    useCase.mockResolvedValue({ ok: true, data: { candidates: 2 } });
    await handler(cronRequest(path, bearer(), '?dryRun=1'));
    expect(useCase).toHaveBeenLastCalledWith({ dryRun: true }, expect.anything());
    await handler(cronRequest(path, bearer(), '?dryRun=true'));
    expect(useCase).toHaveBeenLastCalledWith({ dryRun: false }, expect.anything());
  });

  it('answers 500 without the use case error details when the use case fails', async () => {
    useCase.mockResolvedValueOnce({ ok: false, error: { message: 'secret internal detail' } });
    const res = await handler(cronRequest(path, bearer()));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Internal Server Error' });
  });
});

describe('GET /api/cron/sync-public-thumbnails', () => {
  const path = '/api/cron/sync-public-thumbnails';
  describeCronAuth({ path, handler: syncPublicThumbnails, sideEffects: () => [m.reconcilePublicThumbnails, m.createAppContext] });

  it('reconciles thumbnails as the system actor and returns the report', async () => {
    m.reconcilePublicThumbnails.mockResolvedValueOnce({ checked: 10, fixed: 1 });
    const res = await syncPublicThumbnails(cronRequest(path, bearer()));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ checked: 10, fixed: 1 });
    expect(m.createAppContext).toHaveBeenCalledWith({ actor: { type: 'system', reason: 'sync-public-thumbnails-cron' } });
    expect(m.reconcilePublicThumbnails).toHaveBeenCalledWith(expect.anything(), { dryRun: false });
  });

  it('honours ?dryRun=1', async () => {
    m.reconcilePublicThumbnails.mockResolvedValueOnce({ checked: 10, fixed: 0 });
    await syncPublicThumbnails(cronRequest(path, bearer(), '?dryRun=1'));
    expect(m.reconcilePublicThumbnails).toHaveBeenCalledWith(expect.anything(), { dryRun: true });
  });

  it('answers a generic 500 when reconciling throws', async () => {
    m.reconcilePublicThumbnails.mockRejectedValueOnce(new Error('R2 credentials rejected'));
    const res = await syncPublicThumbnails(cronRequest(path, bearer()));
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('R2');
  });
});
