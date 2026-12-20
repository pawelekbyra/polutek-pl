import { beforeEach, describe, expect, it, vi } from 'vitest';

const m = vi.hoisted(() => ({
  findCommentById: vi.fn(),
  unpin: vi.fn(),
  authorizeComments: vi.fn(),
  recordAuditEventSafe: vi.fn(),
}));

vi.mock('@/lib/modules/comments/infrastructure/comment.repository', () => ({
  CommentRepository: class {
    findCommentById = m.findCommentById;
    unpin = m.unpin;
  },
}));
vi.mock('@/lib/modules/comments/application/authorize-comments', () => ({ authorizeComments: m.authorizeComments }));
vi.mock('@/lib/modules/audit', () => ({ recordAuditEventSafe: m.recordAuditEventSafe }));
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() } }));

import { unpinComment } from '@/lib/modules/comments/application/unpin-comment.use-case';

const ctx = (actor: unknown) => ({ actor, prisma: {} }) as any;
const owner = { type: 'user', userId: 'owner-1' };

beforeEach(() => {
  vi.resetAllMocks();
  m.findCommentById.mockResolvedValue({ id: 'c1', videoId: 'v1', pinnedAt: new Date('2026-12-01T00:00:00Z') });
  m.authorizeComments.mockResolvedValue(null);
  m.unpin.mockResolvedValue(undefined);
});

describe('unpinComment', () => {
  it.each([['guest', { type: 'guest' }], ['admin', { type: 'admin', userId: 'a1' }], ['system', { type: 'system', reason: 'x' }]])(
    'refuses the %s actor before touching the database (platform staff use the panel)',
    async (_name, actor) => {
      const res = await unpinComment({ commentId: 'c1' }, ctx(actor));
      expect(res).toMatchObject({ ok: false, error: { type: 'UNAUTHORIZED' } });
      expect(m.findCommentById).not.toHaveBeenCalled();
      expect(m.unpin).not.toHaveBeenCalled();
    },
  );

  it('answers NOT_FOUND for a comment that does not exist', async () => {
    m.findCommentById.mockResolvedValue(null);
    expect(await unpinComment({ commentId: 'nope' }, ctx(owner))).toMatchObject({ ok: false, error: { type: 'NOT_FOUND' } });
    expect(m.authorizeComments).not.toHaveBeenCalled();
    expect(m.unpin).not.toHaveBeenCalled();
  });

  it('denies a user who may not pin in the comment\'s channel and changes nothing', async () => {
    m.authorizeComments.mockResolvedValue({ type: 'UNAUTHORIZED', message: 'Brak uprawnień.' });
    const res = await unpinComment({ commentId: 'c1' }, ctx({ type: 'user', userId: 'stranger' }));
    expect(res).toMatchObject({ ok: false, error: { type: 'UNAUTHORIZED' } });
    expect(m.authorizeComments).toHaveBeenCalledWith(expect.anything(), 'comment.pin', ['c1']);
    expect(m.unpin).not.toHaveBeenCalled();
    expect(m.recordAuditEventSafe).not.toHaveBeenCalled();
  });

  it('unpins for an authorized user and writes an audit event with the video id', async () => {
    const res = await unpinComment({ commentId: 'c1' }, ctx(owner));
    expect(res.ok).toBe(true);
    expect(m.unpin).toHaveBeenCalledWith('c1');
    expect(m.recordAuditEventSafe).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'COMMENT_UNPIN', targetType: 'COMMENT', targetId: 'c1', metadata: { videoId: 'v1' } }),
    );
  });

  it('is a no-op (no write, no audit) when the comment is not pinned', async () => {
    m.findCommentById.mockResolvedValue({ id: 'c1', videoId: 'v1', pinnedAt: null });
    expect((await unpinComment({ commentId: 'c1' }, ctx(owner))).ok).toBe(true);
    expect(m.unpin).not.toHaveBeenCalled();
    expect(m.recordAuditEventSafe).not.toHaveBeenCalled();
  });

  it('returns a generic DATABASE_ERROR when the write fails, without the database message', async () => {
    m.unpin.mockRejectedValue(new Error('deadlock detected on table Comment'));
    const res = await unpinComment({ commentId: 'c1' }, ctx(owner));
    expect(res).toMatchObject({ ok: false, error: { type: 'DATABASE_ERROR' } });
    expect(JSON.stringify(res)).not.toContain('deadlock');
    expect(m.recordAuditEventSafe).not.toHaveBeenCalled();
  });
});
