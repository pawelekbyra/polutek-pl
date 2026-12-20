import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const m = vi.hoisted(() => ({
  rateLimit: vi.fn(),
  getActorFromAuth: vi.fn(),
  reportComment: vi.fn(),
}));

vi.mock('@/lib/rate-limit', () => ({ rateLimit: m.rateLimit }));
vi.mock('@/lib/api/auth', () => ({ getActorFromAuth: m.getActorFromAuth }));
vi.mock('@/lib/modules/comments', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/modules/comments')>();
  return { ...actual, reportComment: m.reportComment };
});

import { POST } from '@/app/api/comments/[commentId]/report/route';

const params = { params: Promise.resolve({ commentId: 'c-1' }) };
const post = (body?: unknown, raw?: string) =>
  POST(
    new NextRequest('http://localhost/api/comments/c-1/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    }),
    params,
  );

beforeEach(() => {
  vi.resetAllMocks();
  m.getActorFromAuth.mockResolvedValue({ type: 'user', userId: 'u-1' });
  m.rateLimit.mockResolvedValue({ success: true, remaining: 4 });
  m.reportComment.mockResolvedValue({ ok: true, data: undefined });
});

describe('POST /api/comments/[commentId]/report', () => {
  it('requires a signed-in user: a guest gets 401 and nothing is rate-limited or saved', async () => {
    m.getActorFromAuth.mockResolvedValue({ type: 'guest' });
    const res = await post({ reason: 'SPAM' });
    expect(res.status).toBe(401);
    expect(m.rateLimit).not.toHaveBeenCalled();
    expect(m.reportComment).not.toHaveBeenCalled();
  });

  it('limits reports per user (5 per hour) and answers 429 without saving', async () => {
    m.rateLimit.mockResolvedValue({ success: false, remaining: 0 });
    const res = await post({ reason: 'SPAM' });
    expect(res.status).toBe(429);
    expect(m.rateLimit).toHaveBeenCalledWith({ key: 'reports:u-1', limit: 5, windowMs: 60 * 60 * 1000 });
    expect(m.reportComment).not.toHaveBeenCalled();
  });

  it.each([
    ['an unknown reason', { reason: 'BORING' }],
    ['a missing reason', {}],
    ['a note over 500 characters', { reason: 'OTHER', note: 'x'.repeat(501) }],
    ['a note of the wrong type', { reason: 'SPAM', note: 42 }],
  ])('rejects %s with 400', async (_label, body) => {
    const res = await post(body);
    expect(res.status).toBe(400);
    expect(m.reportComment).not.toHaveBeenCalled();
  });

  it('rejects an empty body with 400', async () => {
    expect((await post()).status).toBe(400);
    expect(m.reportComment).not.toHaveBeenCalled();
  });

  it('saves a valid report for the comment in the URL, as the signed-in actor', async () => {
    const res = await post({ reason: 'HARASSMENT', note: 'insults' });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ success: true });
    expect(m.reportComment).toHaveBeenCalledWith(
      { commentId: 'c-1', reason: 'HARASSMENT', note: 'insults' },
      expect.objectContaining({ actor: { type: 'user', userId: 'u-1' } }),
    );
  });

  it.each([
    ['NOT_FOUND', 404],
    ['CONFLICT', 409],
    ['VALIDATION_ERROR', 400],
    ['FORBIDDEN', 403],
    ['DATABASE_ERROR', 500],
  ] as const)('maps the use case error %s to HTTP %i', async (type, status) => {
    m.reportComment.mockResolvedValue({ ok: false, error: { type, message: 'm' } });
    const res = await post({ reason: 'SPAM' });
    expect(res.status).toBe(status);
    expect(await res.json()).toMatchObject({ success: false, error: type });
  });

  it('turns an unexpected throw into a 500 without the internal message', async () => {
    m.reportComment.mockRejectedValue(new Error('relation "CommentReport" does not exist'));
    const res = await post({ reason: 'SPAM' });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain('CommentReport');
  });
});
