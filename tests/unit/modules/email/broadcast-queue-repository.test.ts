import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({ findEligibleRecipients: vi.fn() }));
vi.mock('@/lib/modules/email/infrastructure/broadcast-audience', () => ({ findEligibleRecipients: m.findEligibleRecipients }));

import { BroadcastQueueRepository, summarizeRecipientStatuses } from '@/lib/modules/email/infrastructure/broadcast-queue.repository';

// The repository is mostly SQL and guarded updates; the real Postgres behaviour (SKIP LOCKED) is a job for the
// tests/postgres suite. Here: what each method asks the database for, and the decisions made in TypeScript.
let db: any;
let repo: BroadcastQueueRepository;

beforeEach(() => {
  vi.resetAllMocks();
  db = {
    $queryRaw: vi.fn(),
    $executeRaw: vi.fn(),
    broadcastEmail: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    broadcastEmailRecipient: {
      findMany: vi.fn().mockResolvedValue([]),
      updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      count: vi.fn().mockResolvedValue(0),
      groupBy: vi.fn().mockResolvedValue([]),
    },
  };
  repo = new BroadcastQueueRepository(db);
});

describe('summarizeRecipientStatuses', () => {
  it('groups provider statuses the way the admin reads them', () => {
    expect(
      summarizeRecipientStatuses([
        { status: 'PENDING', _count: 2 },
        { status: 'SENT', _count: 3 },
        { status: 'OPENED', _count: 1 },
        { status: 'BOUNCED', _count: 4 },
        { status: 'COMPLAINED', _count: 1 },
        { status: 'SKIPPED', _count: 5 },
      ]),
    ).toEqual({ pending: 2, sent: 4, failed: 5, skipped: 5 });
  });
});

describe('claimNext', () => {
  it('returns null when nothing is due', async () => {
    db.$queryRaw.mockResolvedValue([]);
    expect(await repo.claimNext(60_000)).toBeNull();
  });

  it('returns the broadcast with a fresh random lease token on every claim', async () => {
    const row = { id: 'b1', subjectPl: 'a', htmlPl: 'b', subjectEn: 'c', htmlEn: 'd' };
    db.$queryRaw.mockResolvedValue([row]);
    const first = await repo.claimNext(60_000);
    const second = await repo.claimNext(60_000);
    expect(first).toMatchObject(row);
    expect(first!.leaseToken).toMatch(/^[0-9a-f-]{36}$/);
    expect(second!.leaseToken).not.toBe(first!.leaseToken);
  });

  it('rounds the lease up to whole seconds and writes the same token it returns', async () => {
    db.$queryRaw.mockResolvedValue([{ id: 'b1', subjectPl: '', htmlPl: '', subjectEn: '', htmlEn: '' }]);
    const claimed = await repo.claimNext(1_500);
    const values = db.$queryRaw.mock.calls[0].slice(1);
    expect(values).toContain(2);
    expect(values).toContain(claimed!.leaseToken);
  });
});

describe('renewLease', () => {
  it('is true while this run still owns the broadcast (one row changed)', async () => {
    db.$executeRaw.mockResolvedValue(1);
    expect(await repo.renewLease('b1', 'tok', 60_000)).toBe(true);
    expect(db.$executeRaw.mock.calls[0].slice(1)).toEqual([60, 'b1', 'tok']);
  });

  it('is false once another run took the broadcast over (no row changed)', async () => {
    db.$executeRaw.mockResolvedValue(0);
    expect(await repo.renewLease('b1', 'old-token', 60_000)).toBe(false);
  });
});

describe('recipients', () => {
  it('loads only PENDING recipients whose retry time has come, oldest first, up to the limit', async () => {
    await repo.loadDueRecipients('b1', 25);
    const arg = db.broadcastEmailRecipient.findMany.mock.calls[0][0];
    expect(arg.where).toMatchObject({ broadcastEmailId: 'b1', status: 'PENDING' });
    expect(arg.where.OR).toEqual([{ nextAttemptAt: null }, { nextAttemptAt: { lte: expect.any(Date) } }]);
    expect(arg.orderBy).toEqual({ createdAt: 'asc' });
    expect(arg.take).toBe(25);
  });

  it('stillEligible maps user ids to the greeting name', async () => {
    m.findEligibleRecipients.mockResolvedValue([{ userId: 'u1', name: 'Ala' }, { userId: 'u2', name: null }]);
    const map = await repo.stillEligible(['u1', 'u2', 'u3']);
    expect(m.findEligibleRecipients).toHaveBeenCalledWith(db, ['u1', 'u2', 'u3']);
    expect([...map.entries()]).toEqual([['u1', { name: 'Ala' }], ['u2', { name: null }]]);
  });

  it('every recipient write is conditional on the recipient still being PENDING (a repeated write changes nothing)', async () => {
    const at = new Date('2026-12-20T10:00:00Z');
    await repo.markSent('r1', 'resend-1');
    await repo.markSkipped('r2', 'unsubscribed');
    await repo.markFailed('r3', 'hard bounce', 3);
    await repo.scheduleRetry('r4', '429', 1, at);

    const calls = db.broadcastEmailRecipient.updateMany.mock.calls.map((c: any[]) => c[0]);
    expect(calls.map((c: any) => c.where)).toEqual([
      { id: 'r1', status: 'PENDING' },
      { id: 'r2', status: 'PENDING' },
      { id: 'r3', status: 'PENDING' },
      { id: 'r4', status: 'PENDING' },
    ]);
    expect(calls[0].data).toMatchObject({ status: 'SENT', resendEmailId: 'resend-1', error: null, attemptCount: { increment: 1 } });
    expect(calls[1].data).toEqual({ status: 'SKIPPED', error: 'unsubscribed' });
    expect(calls[2].data).toEqual({ status: 'FAILED', error: 'hard bounce', attemptCount: 3 });
    expect(calls[3].data).toEqual({ error: '429', attemptCount: 1, nextAttemptAt: at });
  });

  it('hasPending is true only when a PENDING recipient is left', async () => {
    db.broadcastEmailRecipient.count.mockResolvedValueOnce(2).mockResolvedValueOnce(0);
    expect(await repo.hasPending('b1')).toBe(true);
    expect(await repo.hasPending('b1')).toBe(false);
    expect(db.broadcastEmailRecipient.count).toHaveBeenCalledWith({ where: { broadcastEmailId: 'b1', status: 'PENDING' } });
  });
});

describe('release and finalize (lease owner only)', () => {
  it('release clears the lease only for the owner of the token and can delay the next run', async () => {
    const next = new Date('2026-12-20T10:05:00Z');
    await repo.release('b1', 'tok', next);
    expect(db.broadcastEmail.updateMany).toHaveBeenCalledWith({
      where: { id: 'b1', status: 'SENDING', lockedBy: 'tok' },
      data: { lockedUntil: null, lockedBy: null, nextRunAt: next },
    });
  });

  it.each([
    ['all delivered', [{ status: 'SENT', _count: 4 }], 'SENT', 4, 0],
    ['some failed', [{ status: 'SENT', _count: 3 }, { status: 'FAILED', _count: 1 }], 'PARTIAL_FAILED', 3, 1],
    ['all failed', [{ status: 'BOUNCED', _count: 2 }], 'FAILED', 0, 2],
    ['skipped do not count as failures', [{ status: 'SENT', _count: 2 }, { status: 'SKIPPED', _count: 9 }], 'SENT', 2, 0],
  ])('finalize: %s -> %s', async (_label, grouped, status, sentCount, errorCount) => {
    db.broadcastEmailRecipient.groupBy.mockResolvedValue(grouped);
    await repo.finalize('b1', 'tok');
    const arg = db.broadcastEmail.updateMany.mock.calls[0][0];
    expect(arg.where).toEqual({ id: 'b1', status: 'SENDING', lockedBy: 'tok' });
    expect(arg.data).toMatchObject({ status, sentCount, errorCount, lockedUntil: null, lockedBy: null, nextRunAt: null });
    expect(arg.data.sentAt).toBeInstanceOf(Date);
  });
});
