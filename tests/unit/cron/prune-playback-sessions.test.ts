import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from '@/app/api/cron/prune-playback-sessions/route';
import { pruneOldPlaybackEvents, pruneStalePlaybackSessions } from '@/lib/modules/video';

vi.mock('@/lib/modules/video', async () => {
  const actual = await vi.importActual<typeof import('@/lib/modules/video')>('@/lib/modules/video');
  return {
    ...actual,
    pruneStalePlaybackSessions: vi.fn(),
    pruneOldPlaybackEvents: vi.fn(),
  };
});

function makeRequest(authHeader?: string, query = '') {
  return new NextRequest(`http://localhost/api/cron/prune-playback-sessions${query}`, {
    headers: authHeader ? { Authorization: authHeader } : {},
  });
}

describe('GET /api/cron/prune-playback-sessions', () => {
  const CRON_SECRET = 'test_cron_secret';

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.CRON_SECRET = CRON_SECRET;
    vi.mocked(pruneOldPlaybackEvents).mockResolvedValue({ ok: true, data: { dryRun: true, matched: 5, deleted: 0, batches: 0, hasMore: false, cutoff: new Date('2026-09-21T00:00:00.000Z') } } as any);
  });

  it('returns 401 when the Authorization header is missing', async () => {
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
    expect(pruneStalePlaybackSessions).not.toHaveBeenCalled();
  });

  it('returns 401 when the Authorization header does not match CRON_SECRET', async () => {
    const res = await GET(makeRequest('Bearer wrong-secret'));
    expect(res.status).toBe(401);
    expect(pruneStalePlaybackSessions).not.toHaveBeenCalled();
  });

  it('returns 401 when CRON_SECRET is not configured, even with a matching-looking header', async () => {
    delete process.env.CRON_SECRET;
    const res = await GET(makeRequest('Bearer undefined'));
    expect(res.status).toBe(401);
  });

  it('runs the prune use-case and returns its result on a valid request', async () => {
    vi.mocked(pruneStalePlaybackSessions).mockResolvedValue({
      ok: true,
      data: { deletedCount: 42, cutoff: new Date('2026-08-21T00:00:00.000Z') },
    } as any);

    const res = await GET(makeRequest(`Bearer ${CRON_SECRET}`));
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.deletedCount).toBe(42);
    expect(pruneStalePlaybackSessions).toHaveBeenCalledWith({}, expect.anything());
  });

  it('returns 500 if the use-case reports a failure', async () => {
    vi.mocked(pruneStalePlaybackSessions).mockResolvedValue({
      ok: false,
      error: new Error('db down'),
    } as any);

    const res = await GET(makeRequest(`Bearer ${CRON_SECRET}`));

    expect(res.status).toBe(500);
  });

  it('runs the event retention as a DRY RUN by default', async () => {
    vi.mocked(pruneStalePlaybackSessions).mockResolvedValue({ ok: true, data: { deletedCount: 0, cutoff: new Date() } } as any);
    const res = await GET(makeRequest(`Bearer ${CRON_SECRET}`));
    const body = await res.json();
    expect(pruneOldPlaybackEvents).toHaveBeenCalledWith({ dryRun: true }, expect.anything());
    expect(body.events.matched).toBe(5);
  });

  it('deletes events only with ?apply=1', async () => {
    vi.mocked(pruneStalePlaybackSessions).mockResolvedValue({ ok: true, data: { deletedCount: 0, cutoff: new Date() } } as any);
    await GET(makeRequest(`Bearer ${CRON_SECRET}`, '?apply=1'));
    expect(pruneOldPlaybackEvents).toHaveBeenCalledWith({ dryRun: false }, expect.anything());
  });

  it('?dryRun=1 wins over ?apply=1', async () => {
    vi.mocked(pruneStalePlaybackSessions).mockResolvedValue({ ok: true, data: { deletedCount: 0, cutoff: new Date() } } as any);
    await GET(makeRequest(`Bearer ${CRON_SECRET}`, '?apply=1&dryRun=1'));
    expect(pruneOldPlaybackEvents).toHaveBeenCalledWith({ dryRun: true }, expect.anything());
  });
});
