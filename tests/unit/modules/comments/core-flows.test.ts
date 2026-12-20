import { describe, it, expect, vi, beforeEach } from 'vitest';
import { listVideoComments } from '@/lib/modules/comments/application/list-video-comments.use-case';
import { createVideoComment } from '@/lib/modules/comments/application/create-video-comment.use-case';
import { updateComment } from '@/lib/modules/comments/application/update-comment.use-case';
import { deleteComment } from '@/lib/modules/comments/application/delete-comment.use-case';
import { createAppContext } from '@/lib/modules/shared/app-context';
import { checkVideoAccess } from '@/lib/modules/access';
import { recordAuditEvent } from '@/lib/modules/audit';

vi.mock('@/lib/modules/access', () => ({
  checkVideoAccess: vi.fn(),
}));

vi.mock('@/lib/modules/audit', () => ({
  recordAuditEvent: vi.fn(),
  recordAuditEventSafe: vi.fn(),
}));

describe('Comments Core Use Cases', () => {
  let mockPrisma: any;
  const videoId = 'v1';
  const userId = 'u1';

  beforeEach(() => {
    // resetAllMocks, not clearAllMocks: a value set by one test (checkVideoAccess denying access) must not decide the
    // next one. Every test starts from the same defaults: access granted, audit write succeeds.
    vi.resetAllMocks();
    vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: true } } as any);
    vi.mocked(recordAuditEvent).mockResolvedValue(undefined as any);
    mockPrisma = {
      comment: {
        findUnique: vi.fn(),
        findMany: vi.fn(),
        count: vi.fn(),
        create: vi.fn(),
        update: vi.fn(),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
      channelBan: { findUnique: vi.fn().mockResolvedValue(null) },
      video: {
        findUnique: vi.fn(),
      },
      user: { findUnique: vi.fn().mockResolvedValue({ commentMutedUntil: null }) },
      commentReport: {
          createMany: vi.fn().mockResolvedValue({ count: 1 }),
          deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
          updateMany: vi.fn().mockResolvedValue({ count: 0 }),
          findUnique: vi.fn(),
          create: vi.fn(),
      },
      $transaction: vi.fn((cb) => cb(mockPrisma)),
    };
  });

  const createCtx = (actor: any) => createAppContext({ actor, prisma: mockPrisma });

  describe('listVideoComments', () => {
    it('denies if video is not found via access check', async () => {
      (checkVideoAccess as any).mockResolvedValue({ ok: true, data: { hasAccess: false, reason: 'NOT_FOUND' } });
      const result = await listVideoComments({ videoId, sortBy: 'newest', limit: 10 }, createCtx({ type: 'guest' }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.type).toBe('NOT_FOUND');
    });

    it('allows public read when LOGIN_REQUIRED while keeping guest interactions disabled', async () => {
      (checkVideoAccess as any).mockResolvedValue({ ok: true, data: { hasAccess: false, reason: 'LOGIN_REQUIRED' } });
      mockPrisma.video.findUnique.mockResolvedValue({ creator: { userId: 'admin' } });
      mockPrisma.comment.findMany.mockResolvedValue([]);
      mockPrisma.comment.count.mockResolvedValue(0);

      const result = await listVideoComments({ videoId, sortBy: 'newest', limit: 10 }, createCtx({ type: 'guest' }));
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.data.comments).toEqual([]);
        expect(result.data.viewer.canComment).toBe(false);
        expect(result.data.viewer.canReact).toBe(false);
        expect(result.data.viewer.canReport).toBe(false);
      }
    });
  });

  describe('createVideoComment', () => {
    it('denies non-patron on patron-only video (returns FORBIDDEN)', async () => {
      (checkVideoAccess as any).mockResolvedValue({ ok: true, data: { hasAccess: false, reason: 'LOGIN_REQUIRED' } });
      mockPrisma.video.findUnique.mockResolvedValue({ id: videoId, creatorId: 'c1', creator: { userId: 'channel-owner' } });
      const result = await createVideoComment({ videoId, text: 'hello' }, createCtx({ type: 'user', userId }));
      expect(result.ok).toBe(false);
      if (!result.ok) {
          expect(result.error.type).toBe('FORBIDDEN');
          expect(result.error.message).toBe('Brak uprawnień do komentowania.');
      }
    });

    it('allows patron on patron-only video', async () => {
      (checkVideoAccess as any).mockResolvedValue({ ok: true, data: { hasAccess: true } });
      mockPrisma.video.findUnique.mockResolvedValue({ id: videoId, creatorId: 'c1', creator: { userId: 'channel-owner' } });
      mockPrisma.comment.create.mockResolvedValue({ id: 'new-c', createdAt: new Date(), updatedAt: new Date() });
      mockPrisma.comment.findUnique.mockResolvedValue({ id: 'new-c', videoId, createdAt: new Date(), updatedAt: new Date(), author: { id: userId, role: 'USER' }, reactions: [] });

      const result = await createVideoComment({ videoId, text: 'hello' }, createCtx({ type: 'user', userId }));
      expect(result.ok).toBe(true);
    });

    it('refuses a comment from an account muted by moderation, before any access check or write', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ commentMutedUntil: new Date(Date.now() + 3_600_000) });
      const result = await createVideoComment({ videoId, text: 'hello' }, createCtx({ type: 'user', userId }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result).toMatchObject({ error: { type: 'FORBIDDEN', message: expect.stringContaining('wyłączone') } });
      expect(checkVideoAccess).not.toHaveBeenCalled();
      expect(mockPrisma.comment.create).not.toHaveBeenCalled();
    });

    it('lets an account whose mute has expired comment again', async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ commentMutedUntil: new Date(Date.now() - 1000) });
      (checkVideoAccess as any).mockResolvedValue({ ok: true, data: { hasAccess: true } });
      mockPrisma.video.findUnique.mockResolvedValue({ id: videoId, creatorId: 'c1', creator: { userId: 'channel-owner' } });
      mockPrisma.comment.create.mockResolvedValue({ id: 'new-c', createdAt: new Date(), updatedAt: new Date() });
      mockPrisma.comment.findUnique.mockResolvedValue({ id: 'new-c', videoId, createdAt: new Date(), updatedAt: new Date(), author: { id: userId, role: 'USER' }, reactions: [] });
      const result = await createVideoComment({ videoId, text: 'hello' }, createCtx({ type: 'user', userId }));
      expect(result.ok).toBe(true);
    });
  });

  describe('updateComment', () => {
    it('denies non-owner', async () => {
      mockPrisma.comment.findUnique.mockResolvedValue({ id: 'c1', authorId: 'other', status: 'VISIBLE' });
      const result = await updateComment({ commentId: 'c1', text: 'new text' }, createCtx({ type: 'user', userId }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.type).toBe('FORBIDDEN');
    });

    it('allows owner', async () => {
      mockPrisma.comment.findUnique.mockResolvedValue({ id: 'c1', authorId: userId, videoId, status: 'VISIBLE', createdAt: new Date(), updatedAt: new Date(), author: { id: userId, role: 'USER' }, reactions: [] });
      mockPrisma.comment.update.mockResolvedValue({ id: 'c1' });
      mockPrisma.video.findUnique.mockResolvedValue({ creator: { userId: 'admin' } });

      const result = await updateComment({ commentId: 'c1', text: 'new text' }, createCtx({ type: 'user', userId }));
      expect(result.ok).toBe(true);
    });
  });

  describe('deleteComment', () => {
    it('allows moderator to delete', async () => {
      mockPrisma.comment.findUnique.mockResolvedValue({ id: 'c1', authorId: 'other', videoId });
      mockPrisma.video.findUnique.mockResolvedValue({ creator: { userId: 'mod' } });

      const result = await deleteComment({ commentId: 'c1' }, createCtx({ type: 'user', userId: 'mod' }));
      expect(result.ok).toBe(true);
    });

    it('denies regular user deleting someone else comment', async () => {
      mockPrisma.comment.findUnique.mockResolvedValue({ id: 'c1', authorId: 'other', videoId });
      mockPrisma.video.findUnique.mockResolvedValue({ creator: { userId: 'mod' } });

      const result = await deleteComment({ commentId: 'c1' }, createCtx({ type: 'user', userId: 'user2' }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error.type).toBe('FORBIDDEN');
    });
  });
});
