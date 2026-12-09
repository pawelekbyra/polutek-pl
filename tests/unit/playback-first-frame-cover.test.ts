import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PlaybackService } from '@/lib/modules/playback';
import { toPublicPlaybackPlan } from '@/lib/modules/playback/application/public-playback-plan';
import { firstFrameCoverUrl } from '@/lib/modules/playback/domain/first-frame-cover';
import { createAppContext } from '@/lib/modules/shared/app-context';
import { checkVideoAccess } from '@/lib/modules/access';
import { isSafeFirstFrameFile, FIRST_FRAME_FILE, hlsContentType } from '@/lib/modules/video-pipeline/domain/keys';
import { FIRST_FRAME_FILE as ENCODER_FIRST_FRAME_FILE } from '@/scripts/hls/encode-hls.mjs';
import { parsePath, verifyToken } from '@/workers/hls-edge/worker.mjs';
import type { Actor } from '@/lib/modules/shared/actor';

// The player's first-frame cover (docs/operations/VIDEO-PIPELINE.md §11): a file of the stream, under the stream's
// token, only in a plan that may play. Never for a denied viewer, a premiere or a version without one.

vi.mock('@/lib/modules/access', () => ({ checkVideoAccess: vi.fn() }));

const VIDEO_ID = 'c52f0407-b0e8-4b5c-b6d3-a9f152653002';
const SECRET = 's'.repeat(40);
const ATTEMPT = '0f6c2b1e-4a7d-4c3b-9e2f-1a2b3c4d5e6f';

const asset = (over: Record<string, unknown> = {}) => ({
  id: 'self', videoId: VIDEO_ID, provider: 'SELF_HLS', objectKey: `videos/${VIDEO_ID}/v/v2/attempts/${ATTEMPT}`, bucket: 'polutek-hls',
  processingState: 'READY', isPrimary: true, mimeType: null, sizeBytes: null, firstFrameFile: 'first-frame.jpg',
  createdAt: new Date(), updatedAt: new Date(), ...over,
});

describe('first-frame cover in the playback plan', () => {
  const prisma = {
    video: { findUnique: vi.fn() },
    videoPlaybackSession: { create: vi.fn(), findUnique: vi.fn() },
  };
  const video = (over: Record<string, unknown> = {}, assetOver: Record<string, unknown> = {}) => {
    const a = asset(assetOver);
    return {
      id: VIDEO_ID, title: 'Film', thumbnailUrl: '/t.jpg', tier: 'LOGGED_IN', status: 'PUBLISHED',
      publishedAt: new Date(Date.now() - 86_400_000), premiereAt: null,
      activePlaybackRoute: { asset: a }, assets: [a], ...over,
    };
  };
  const plan = (actor: Actor = { type: 'user', userId: 'u1' }) =>
    PlaybackService.createPlaybackPlanWithContext(VIDEO_ID, createAppContext({ actor, prisma: prisma as never }));

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.HLS_TOKEN_SECRET = SECRET;
    delete process.env.HLS_DELIVERY_BASE_URL;
    prisma.video.findUnique.mockResolvedValue(video());
    prisma.videoPlaybackSession.create.mockResolvedValue({ id: 'sess-1' });
    vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: true } } as never);
  });
  afterEach(() => {
    delete process.env.HLS_TOKEN_SECRET;
  });

  it('gives an allowed viewer the cover under the SAME token and folder as the stream, and the Worker serves it', async () => {
    const result = await plan();
    const master = result.source!.playbackUrl!;
    const cover = result.source!.coverUrl!;
    expect(cover).toBe(master.replace(/master\.m3u8$/, 'first-frame.jpg'));
    const parsed = parsePath(new URL(cover).pathname);
    expect(parsed).toMatchObject({ videoId: VIDEO_ID, version: `v2~${ATTEMPT}`, rest: 'first-frame.jpg', ext: 'jpg' });
    expect(await verifyToken(SECRET, parsed!.videoId, parsed!.version, parsed!.token, Math.floor(Date.now() / 1000))).toBe(true);
    // A signed-in-only video: protected token (private, short-lived cache at the edge), like its segments.
    expect(parsed!.token.endsWith('.pub')).toBe(false);
    // The thumbnail stays the fallback.
    expect(result.source!.posterUrl).toBeTruthy();
  });

  it('a version without a first frame (encoded before the cover existed) has no coverUrl: the player uses the thumbnail', async () => {
    prisma.video.findUnique.mockResolvedValue(video({}, { firstFrameFile: null }));
    const result = await plan();
    expect(result.source?.playbackUrl).toBeTruthy();
    expect(result.source?.coverUrl).toBeUndefined();
  });

  it('never puts an unexpected stored file name into a URL', async () => {
    for (const bad of ['../master.m3u8', 'x/first-frame.jpg', 'first-frame.png', 'FIRST.jpg', '']) {
      prisma.video.findUnique.mockResolvedValue(video({}, { firstFrameFile: bad }));
      expect((await plan()).source?.coverUrl).toBeUndefined();
    }
  });

  it('a denied viewer (guest on a signed-in video, patron zone, paid) gets no cover, token or source at all', async () => {
    for (const reason of ['LOGIN_REQUIRED', 'PASS_REQUIRED', 'PAYMENT_REQUIRED']) {
      vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: false, reason } } as never);
      const result = toPublicPlaybackPlan(await plan({ type: 'guest' }));
      expect(result.source).toBeUndefined();
      expect(JSON.stringify(result)).not.toContain('first-frame');
      expect(JSON.stringify(result)).not.toContain('/h/');
    }
  });

  it('a premiere that has not started yet exposes no cover', async () => {
    prisma.video.findUnique.mockResolvedValue(video({ premiereAt: new Date(Date.now() + 3_600_000) }));
    vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: true, premiereAt: new Date(Date.now() + 3_600_000).toISOString() } } as never);
    const result = await plan();
    expect(JSON.stringify(result)).not.toContain('first-frame');
  });
});

describe('first-frame file name', () => {
  it('is the same in the encoder, the pipeline and the plan', () => {
    expect(ENCODER_FIRST_FRAME_FILE).toBe(FIRST_FRAME_FILE);
    expect(isSafeFirstFrameFile(FIRST_FRAME_FILE)).toBe(true);
    expect(hlsContentType(FIRST_FRAME_FILE)).toBe('image/jpeg');
    expect(hlsContentType('first-frame.webp')).toBe('image/webp');
    expect(firstFrameCoverUrl('https://v/h/t/id/v1', FIRST_FRAME_FILE)).toBe('https://v/h/t/id/v1/first-frame.jpg');
  });

  it('rejects anything but one plain image name', () => {
    for (const bad of [null, undefined, '', '../x.jpg', 'a/b.jpg', 'x.png', '.jpg', 'A.jpg']) {
      expect(isSafeFirstFrameFile(bad as string)).toBe(false);
      expect(firstFrameCoverUrl('https://v/h/t/id/v1', bad as string)).toBeNull();
    }
  });
});
