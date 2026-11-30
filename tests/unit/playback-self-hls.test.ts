import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { PlaybackService } from '@/lib/modules/playback';
import { createAppContext } from '@/lib/modules/shared/app-context';
import { checkVideoAccess } from '@/lib/modules/access';
import { parseSelfHlsObjectKey } from '@/lib/modules/playback/application/self-hls-plan';
import { SELF_HLS_PROTECTED_DEFAULT_TTL_SECONDS, SelfHlsTokenService } from '@/lib/modules/playback/infrastructure/self-hls-token.service';
import { verifyToken } from '@/workers/hls-edge/worker.mjs';
import { resolvePlaybackSource } from '@/app/components/playback-source';
import type { Actor } from '@/lib/modules/shared/actor';

vi.mock('@/lib/modules/access', () => ({ checkVideoAccess: vi.fn() }));

const VIDEO_ID = 'c52f0407-b0e8-4b5c-b6d3-a9f152653002';
const SECRET = 's'.repeat(40);

const asset = (over: Record<string, unknown>) => ({
  id: 'a',
  videoId: VIDEO_ID,
  provider: 'SELF_HLS',
  objectKey: `videos/${VIDEO_ID}/v/v1`,
  bucket: 'polutek-hls',
  processingState: 'READY',
  isPrimary: false,
  mimeType: null,
  sizeBytes: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

describe('SELF_HLS playback plan', () => {
  const prisma = {
    video: { findUnique: vi.fn() },
    videoPlaybackSession: { create: vi.fn(), findUnique: vi.fn() },
  };

  const selfAsset = asset({ id: 'self', isPrimary: true });
  // Legacy provider rows that still sit in the DB (inactive): they must be ignored.
  const legacyAssets = ['CLOUDFLARE_STREAM', 'MUX', 'YOUTUBE', 'VIMEO', 'VERCEL_BLOB', 'R2'].map((provider, i) =>
    asset({ id: `legacy-${i}`, provider, objectKey: 'legacy-key', updatedAt: new Date(Date.now() + 1000 + i) }),
  );

  function video(over: Record<string, unknown> = {}) {
    return {
      id: VIDEO_ID,
      title: 'Czesc',
      thumbnailUrl: '/t.jpg',
      tier: 'LOGGED_IN',
      status: 'PUBLISHED',
      publishedAt: new Date(Date.now() - 86_400_000),
      premiereAt: null,
      videoUrl: 'https://raw.example.com/legacy.mp4',
      activePlaybackRoute: { asset: selfAsset },
      assets: [selfAsset, ...legacyAssets],
      ...over,
    };
  }

  const plan = (actor: Actor) =>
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

  it('issues a signed master URL the Worker accepts, for an allowed viewer', async () => {
    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('READY');
    expect(result.source?.kind).toBe('self_hls');
    const url = new URL(result.source!.playbackUrl!);
    expect(url.origin).toBe('https://video.pawelperfect.com');
    const [, , token, id, version, file] = url.pathname.split('/');
    expect(id).toBe(VIDEO_ID);
    expect(version).toBe('v1');
    expect(file).toBe('master.m3u8');
    expect(await verifyToken(SECRET, id, version, token, Math.floor(Date.now() / 1000))).toBe(true);
    expect(result.tracking.playbackSessionId).toBe('sess-1');
    expect(prisma.videoPlaybackSession.create.mock.calls[0][0].data.sourceKind).toBe('self_hls');
    // The client player can use it.
    expect(resolvePlaybackSource({ kind: result.source!.kind, playbackUrl: result.source!.playbackUrl }).mode).toBe('custom-player');
    // Nothing of the legacy rows or the raw videoUrl leaks into the plan.
    expect(JSON.stringify(result)).not.toMatch(/legacy|raw\.example\.com|fallback/);
  });

  it('binds new attempt-scoped assets to their exact attempt in the signed delivery version', async () => {
    const attemptId = '9a4186c7-ef23-4a16-a3e0-8db8e89302d1';
    const attemptAsset = asset({
      id: 'attempt',
      objectKey: `videos/${VIDEO_ID}/v/v1/attempts/${attemptId}`,
      isPrimary: true,
    });
    prisma.video.findUnique.mockResolvedValue(video({
      activePlaybackRoute: { asset: attemptAsset },
      assets: [attemptAsset, ...legacyAssets],
    }));

    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('READY');
    const url = new URL(result.source!.playbackUrl!);
    const [, , token, id, version, file] = url.pathname.split('/');
    expect(id).toBe(VIDEO_ID);
    expect(version).toBe(`v1~${attemptId}`);
    expect(file).toBe('master.m3u8');
    expect(await verifyToken(SECRET, id, version, token, Math.floor(Date.now() / 1000))).toBe(true);
  });

  it('never exposes any URL or token to a denied viewer', async () => {
    vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: false, reason: 'LOGIN_REQUIRED' } } as never);
    const result = await plan({ type: 'guest' });
    expect(result.status).toBe('LOGIN_REQUIRED');
    expect(result.canPlay).toBe(false);
    expect(result.source).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/video\.pawelperfect\.com|self_hls|\/h\/|raw\.example\.com/);
    expect(prisma.videoPlaybackSession.create).not.toHaveBeenCalled();
  });

  it('keeps the premiere gate in front of own HLS', async () => {
    prisma.video.findUnique.mockResolvedValue(video({ premiereAt: new Date(Date.now() + 86_400_000) }));
    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('COMING_SOON');
    expect(JSON.stringify(result)).not.toContain('/h/');
    expect(prisma.videoPlaybackSession.create).not.toHaveBeenCalled();
  });

  it('ignores a legacy route and legacy assets: no own-HLS asset means nothing plays', async () => {
    prisma.video.findUnique.mockResolvedValue(video({
      activePlaybackRoute: { asset: legacyAssets[0] },
      assets: legacyAssets,
    }));
    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('NO_PRIMARY_ASSET');
    expect(result.canPlay).toBe(false);
    expect(result.source).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/legacy|raw\.example\.com|\/h\//);
    expect(prisma.videoPlaybackSession.create).not.toHaveBeenCalled();
  });

  it('plays own HLS even when the active route still points at a legacy provider', async () => {
    prisma.video.findUnique.mockResolvedValue(video({ activePlaybackRoute: { asset: legacyAssets[1] } }));
    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('READY');
    expect(result.source?.kind).toBe('self_hls');
  });

  it('reports PROCESSING (no URL) while the own-HLS asset is still encoding', async () => {
    const encoding = asset({ id: 'enc', isPrimary: true, processingState: 'PROCESSING' });
    prisma.video.findUnique.mockResolvedValue(video({ activePlaybackRoute: null, assets: [encoding, ...legacyAssets] }));
    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('PROCESSING');
    expect(result.source).toBeUndefined();
    expect(prisma.videoPlaybackSession.create).not.toHaveBeenCalled();
  });

  it('fails closed (ERROR, no URL, no session) when the delivery secret is not configured', async () => {
    delete process.env.HLS_TOKEN_SECRET;
    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('ERROR');
    expect(result.canPlay).toBe(false);
    expect(result.source).toBeUndefined();
    expect(JSON.stringify(result)).not.toMatch(/\/h\/|legacy/);
    expect(prisma.videoPlaybackSession.create).not.toHaveBeenCalled();
  });

  it('returns ERROR when resolving the source fails unexpectedly', async () => {
    prisma.videoPlaybackSession.create.mockRejectedValue(new Error('db down'));
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const result = await plan({ type: 'user', userId: 'u1' });
    spy.mockRestore();
    expect(result.status).toBe('ERROR');
    expect(result.canPlay).toBe(false);
    expect(result.source).toBeUndefined();
    expect(result.diagnostics.warnings).toContain('Failed to resolve own HLS playback source');
  });

  it('says the video is unavailable when it does not exist', async () => {
    prisma.video.findUnique.mockResolvedValue(null);
    vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: true } } as never);
    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('UNAVAILABLE');
    expect(result.source).toBeUndefined();
  });

  it('hands the subtitle tracks to an allowed viewer (https or same-site only)', async () => {
    prisma.video.findUnique.mockResolvedValue(video({
      subtitleUrlPl: 'https://subs.example.com/pl.vtt',
      subtitleUrlEn: 'javascript:alert(1)',
    }));
    const result = await plan({ type: 'user', userId: 'u1' });
    expect(result.status).toBe('READY');
    expect(result.player.textTracks).toEqual([
      { src: 'https://subs.example.com/pl.vtt', label: 'Polski', language: 'pl', kind: 'subtitles' },
    ]);

    prisma.video.findUnique.mockResolvedValue(video({ subtitleUrlPl: '/subs/pl.vtt', subtitleUrlEn: 'http://plain.example.com/en.vtt' }));
    const second = await plan({ type: 'user', userId: 'u1' });
    expect(second.player.textTracks?.map((t) => t.src)).toEqual(['/subs/pl.vtt']);
  });

  describe('token renewal of an open player (reuseSessionId)', () => {
    const renew = (actor: Actor, reuseSessionId: string, fingerprint = { ip: 'ip1', ua: 'ua1' }) =>
      PlaybackService.createPlaybackPlanWithContext(
        VIDEO_ID,
        createAppContext({ actor, prisma: prisma as never }),
        fingerprint.ip,
        fingerprint.ua,
        { reuseSessionId },
      );
    const session = (over: Record<string, unknown> = {}) => ({
      id: 'sess-old', videoId: VIDEO_ID, userId: 'u1', ipHash: 'ip1', userAgentHash: 'ua1',
      isAdminPreview: false, createdAt: new Date(Date.now() - 6 * 3600_000), ...over,
    });

    it('keeps the viewer\'s own session and issues a fresh token', async () => {
      prisma.videoPlaybackSession.findUnique.mockResolvedValue(session());
      const result = await renew({ type: 'user', userId: 'u1' }, 'sess-old');
      expect(result.status).toBe('READY');
      expect(result.tracking.playbackSessionId).toBe('sess-old');
      expect(result.source?.playbackUrl).toContain('/h/');
      expect(prisma.videoPlaybackSession.create).not.toHaveBeenCalled();
    });

    it('keeps a guest session only for the same fingerprint', async () => {
      prisma.videoPlaybackSession.findUnique.mockResolvedValue(session({ userId: null }));
      expect((await renew({ type: 'guest' }, 'sess-old')).tracking.playbackSessionId).toBe('sess-old');
      expect((await renew({ type: 'guest' }, 'sess-old', { ip: 'other', ua: 'ua1' })).tracking.playbackSessionId).toBe('sess-1');
    });

    it.each([
      ['another user', session({ userId: 'u2' })],
      ['another video', session({ videoId: 'other-video-id-123' })],
      ['a session older than a day', session({ createdAt: new Date(Date.now() - 25 * 3600_000) })],
      ['an admin preview session', session({ isAdminPreview: true })],
      ['a missing session', null],
    ])('creates a new session instead of reusing %s', async (_label, existing) => {
      prisma.videoPlaybackSession.findUnique.mockResolvedValue(existing);
      const result = await renew({ type: 'user', userId: 'u1' }, 'sess-old');
      expect(result.tracking.playbackSessionId).toBe('sess-1');
      expect(prisma.videoPlaybackSession.create).toHaveBeenCalledTimes(1);
    });

    it('still runs the access check: a renewal for a viewer who lost access gets no URL', async () => {
      vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: false, reason: 'LOGIN_REQUIRED' } } as never);
      prisma.videoPlaybackSession.findUnique.mockResolvedValue(session());
      const result = await renew({ type: 'guest' }, 'sess-old');
      expect(result.canPlay).toBe(false);
      expect(JSON.stringify(result)).not.toContain('/h/');
      expect(prisma.videoPlaybackSession.findUnique).not.toHaveBeenCalled();
    });
  });

  it('only accepts object keys that belong to the video', () => {
    expect(parseSelfHlsObjectKey(`videos/${VIDEO_ID}/v/v1`, VIDEO_ID)).toBe('v1');
    const attemptId = '9a4186c7-ef23-4a16-a3e0-8db8e89302d1';
    expect(parseSelfHlsObjectKey(`videos/${VIDEO_ID}/v/v1/attempts/${attemptId}`, VIDEO_ID)).toBe(`v1~${attemptId}`);
    expect(parseSelfHlsObjectKey(`videos/other-video-id/v/v1`, VIDEO_ID)).toBeNull();
    expect(parseSelfHlsObjectKey(`videos/${VIDEO_ID}/v/v1/attempts/not-a-uuid`, VIDEO_ID)).toBeNull();
    expect(parseSelfHlsObjectKey(`videos/${VIDEO_ID}/v/../x`, VIDEO_ID)).toBeNull();
  });

  it('token signing validates input and honours the base URL', () => {
    expect(() => SelfHlsTokenService.sign({ videoId: '../x', version: 'v1', secret: SECRET })).toThrow();
    expect(() => SelfHlsTokenService.sign({ videoId: VIDEO_ID, version: 'v1', secret: 'short' })).toThrow();
    const signed = SelfHlsTokenService.sign({ videoId: VIDEO_ID, version: 'v1', secret: SECRET, ttlSeconds: 60 }, 'https://example.test');
    expect(signed.masterUrl.startsWith('https://example.test/h/')).toBe(true);
    expect(signed.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 61_000);
    expect(SelfHlsTokenService.baseUrl({ HLS_DELIVERY_BASE_URL: 'https://v.test/' } as never)).toBe('https://v.test');
  });

  describe('delivery token lifetime and kind (audit S08, S09)', () => {
    const user: Actor = { type: 'user', userId: 'u1' };
    const ttlOf = (r: Awaited<ReturnType<typeof plan>>) => Math.round((new Date(r.source!.expiresAt!).getTime() - Date.now()) / 1000);
    const tokenOf = (r: Awaited<ReturnType<typeof plan>>) => new URL(r.source!.playbackUrl!).pathname.split('/')[2];

    afterEach(() => {
      delete process.env.HLS_TOKEN_TTL_PROTECTED_SECONDS;
      delete process.env.HLS_TOKEN_TTL_PUBLIC_SECONDS;
      delete process.env.HLS_PUBLIC_TOKEN_MARKER;
    });

    it('protected video (LOGGED_IN): 5 minute token (DP05) without the public marker', async () => {
      const r = await plan(user);
      expect(ttlOf(r)).toBeGreaterThan(5 * 60 - 5);
      expect(ttlOf(r)).toBeLessThanOrEqual(5 * 60);
      expect(r.source!.expiresAt).toBeDefined();
      expect(tokenOf(r).endsWith('.pub')).toBe(false);
    });

    it.each(['PAID', 'SOMETHING_UNKNOWN'])('tier %s is protected too (raw tier, never public by default)', async (tier) => {
      prisma.video.findUnique.mockResolvedValue(video({ tier }));
      const r = await plan(user);
      expect(ttlOf(r)).toBeLessThanOrEqual(5 * 60);
      expect(tokenOf(r).endsWith('.pub')).toBe(false);
    });

    it('public published video keeps the 6 hour token, with the signed public marker', async () => {
      prisma.video.findUnique.mockResolvedValue(video({ tier: 'PUBLIC' }));
      const r = await plan({ type: 'guest' });
      expect(ttlOf(r)).toBeGreaterThan(6 * 3600 - 5);
      const token = tokenOf(r);
      expect(token.endsWith('.pub')).toBe(true);
      const id = new URL(r.source!.playbackUrl!).pathname.split('/')[3];
      expect(await verifyToken(SECRET, id, 'v1', token, Math.floor(Date.now() / 1000))).toBe(true);
    });

    it('a public video in the patron zone, a draft preview and an adult video are protected', async () => {
      prisma.video.findUnique.mockResolvedValue(video({ tier: 'PUBLIC' }));
      vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: true, premiumPassGated: true } } as never);
      expect(tokenOf(await plan(user)).endsWith('.pub')).toBe(false);

      vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: true } } as never);
      prisma.video.findUnique.mockResolvedValue(video({ tier: 'PUBLIC', status: 'DRAFT' }));
      expect(tokenOf(await plan({ type: 'admin', userId: 'a1' } as Actor)).endsWith('.pub')).toBe(false);

      prisma.video.findUnique.mockResolvedValue(video({ tier: 'PUBLIC', isAdult: true }));
      expect(tokenOf(await plan(user)).endsWith('.pub')).toBe(false);
    });

    it('a pass that ends sooner than the TTL caps the token; a lifetime pass keeps the full TTL', async () => {
      const endsIn = 3 * 60;
      vi.mocked(checkVideoAccess).mockResolvedValue({
        ok: true,
        data: { hasAccess: true, premiumPassGated: true, premiumPassUntil: new Date(Date.now() + endsIn * 1000).toISOString() },
      } as never);
      const capped = await plan(user);
      expect(ttlOf(capped)).toBeLessThanOrEqual(endsIn);
      expect(ttlOf(capped)).toBeGreaterThan(endsIn - 5);

      vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: true, premiumPassGated: true } } as never);
      expect(ttlOf(await plan(user))).toBeGreaterThan(5 * 60 - 5);
    });

    it('TTLs are configurable, clamped, and fall back on garbage', async () => {
      process.env.HLS_TOKEN_TTL_PROTECTED_SECONDS = '900';
      expect(ttlOf(await plan(user))).toBeLessThanOrEqual(900);
      expect(ttlOf(await plan(user))).toBeGreaterThan(900 - 5);
      process.env.HLS_TOKEN_TTL_PROTECTED_SECONDS = '5';
      expect(SelfHlsTokenService.ttlSeconds({ isPublic: false })).toBe(300);
      process.env.HLS_TOKEN_TTL_PROTECTED_SECONDS = 'abc';
      expect(SelfHlsTokenService.ttlSeconds({ isPublic: false })).toBe(300);
      delete process.env.HLS_TOKEN_TTL_PROTECTED_SECONDS;
      expect(SelfHlsTokenService.ttlSeconds({ isPublic: false })).toBe(SELF_HLS_PROTECTED_DEFAULT_TTL_SECONDS);
      expect(SELF_HLS_PROTECTED_DEFAULT_TTL_SECONDS).toBe(300);
      process.env.HLS_TOKEN_TTL_PUBLIC_SECONDS = '7200';
      expect(SelfHlsTokenService.ttlSeconds({ isPublic: true })).toBe(7200);
    });

    it('a grant that ended already still gets the minimum TTL, never a negative one', () => {
      expect(SelfHlsTokenService.ttlSeconds({ isPublic: false, accessEndsAt: new Date(Date.now() - 1000) })).toBe(30);
    });

    it('HLS_PUBLIC_TOKEN_MARKER=off issues the original format for public videos (rollback with an old Worker)', async () => {
      process.env.HLS_PUBLIC_TOKEN_MARKER = 'off';
      prisma.video.findUnique.mockResolvedValue(video({ tier: 'PUBLIC' }));
      expect(tokenOf(await plan({ type: 'guest' })).endsWith('.pub')).toBe(false);
    });

    it('a renewal re-checks access in full: a viewer who lost access gets no token', async () => {
      vi.mocked(checkVideoAccess).mockResolvedValue({ ok: true, data: { hasAccess: false, reason: 'PASS_REQUIRED' } } as never);
      const r = await PlaybackService.createPlaybackPlanWithContext(
        VIDEO_ID,
        createAppContext({ actor: user, prisma: prisma as never }),
        'ip1',
        'ua1',
        { reuseSessionId: 'sess-old' },
      );
      expect(r.canPlay).toBe(false);
      expect(r.source).toBeUndefined();
      expect(vi.mocked(checkVideoAccess)).toHaveBeenCalled();
    });
  });
});
