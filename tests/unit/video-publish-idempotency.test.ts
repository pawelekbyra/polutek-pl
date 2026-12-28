import { describe, it, expect, vi, beforeEach } from 'vitest';
import { attemptPublishAfterAssetReady, requestPublishAfterAssetReady } from '../../lib/modules/video/application/publish-after-asset-ready.use-case';
import { publishAdminVideo } from '../../lib/modules/video/application/publish-admin-video.use-case';
import { unlistAdminVideo } from '../../lib/modules/video/application/unlist-admin-video.use-case';
import { recordAuditEvent } from '../../lib/modules/audit';

vi.mock('../../lib/modules/video/application/publish-admin-video.use-case', () => ({
  publishAdminVideo: vi.fn()
}));

vi.mock('../../lib/modules/video/application/unlist-admin-video.use-case', () => ({
  unlistAdminVideo: vi.fn()
}));

vi.mock('../../lib/modules/audit', () => ({
  recordAuditEvent: vi.fn().mockResolvedValue({})
}));

vi.mock('../../lib/modules/channel', async () => ({
  // Real pure domain exports of the barrel (policy, errors): the use cases import them from "@/lib/modules/channel".
  ...(await vi.importActual<object>('../../lib/modules/channel/domain/channel.policy')),
  ...(await vi.importActual<object>('../../lib/modules/channel/domain/channel.errors')),
  MainChannelService: {
    getRequired: vi.fn(async (ctx: any) => ({ id: ctx.channelId ?? 'main-channel-id', status: 'ACTIVE', deletedAt: null })),
  },
}));

const readyRouteVideo = {
  id: 'placeholder',
  title: 'Placeholder',
  slug: 'placeholder',
  tier: 'PUBLIC',
  status: 'DRAFT',
  activePlaybackRoute: {
    asset: { provider: 'SELF_HLS', processingState: 'READY', objectKey: 'videos/video-123/v/v1' },
  },
};

const noRouteVideo = {
  id: 'placeholder',
  title: 'Placeholder',
  slug: 'placeholder',
  tier: 'PUBLIC',
  status: 'DRAFT',
  activePlaybackRoute: null,
};

const mockPrisma: any = {
  video: {
    findUnique: vi.fn(),
    // Backs VideoRepository.findByIdForMainChannel(), consulted by
    // VideoPolicy.getPublicationBlockers() to decide readiness. Default: a ready active
    // playback route exists, so publication is allowed to proceed.
    findFirst: vi.fn().mockResolvedValue(readyRouteVideo),
    update: vi.fn()
  },
  // Legacy store of the target visibility (rows written before Video.publishAfterAssetReadyVisibility existed).
  appSetting: {
    findUnique: vi.fn().mockResolvedValue(null),
    deleteMany: vi.fn().mockResolvedValue({ count: 0 }),
    upsert: vi.fn(),
  },
  $transaction: vi.fn((cb) => cb(mockPrisma))
};

const mockCtx: any = {
  prisma: mockPrisma,
  actor: { type: 'admin', userId: 'admin-id' },
  channelId: 'main-channel-id',
};

describe('attemptPublishAfterAssetReady Idempotency', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.video.findFirst.mockResolvedValue(readyRouteVideo);
  });

  it('should not record redundant audit logs for the same failure', async () => {
    const videoId = 'video-123';
    const errorMessage = 'Podaj tytuł przed publikacją filmu.';

    // First call: fail with error
    mockPrisma.video.findUnique.mockResolvedValueOnce({
      id: videoId,
      creatorId: 'main-channel-id',
      status: 'DRAFT',
      publishAfterAssetReady: true,
      publishAfterAssetReadyCompletedAt: null,
      publishAfterAssetReadyVisibility: 'PUBLISHED',
    });

    vi.mocked(publishAdminVideo).mockResolvedValueOnce({
      ok: false,
      error: { message: errorMessage, code: 'VIDEO_NOT_READY_FOR_PUBLICATION' }
    });

    // Mock current status check in attemptPublishAfterAssetReady (it calls findUnique again after publishAdminVideo fails)
    mockPrisma.video.findUnique.mockResolvedValueOnce({
      publishAfterAssetReadyError: null
    });

    await attemptPublishAfterAssetReady(videoId, mockCtx);

    expect(mockPrisma.video.update).toHaveBeenCalledTimes(1);
    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'VIDEO_PUBLISH_AFTER_ASSET_READY_FAILED',
      metadata: expect.objectContaining({ error: errorMessage })
    }), expect.anything());

    // Second call: same error
    vi.clearAllMocks();
    mockPrisma.video.findFirst.mockResolvedValue(readyRouteVideo);

    mockPrisma.video.findUnique.mockResolvedValueOnce({
      id: videoId,
      creatorId: 'main-channel-id',
      status: 'DRAFT',
      publishAfterAssetReady: true,
      publishAfterAssetReadyCompletedAt: null,
      publishAfterAssetReadyVisibility: 'PUBLISHED',
    });

    vi.mocked(publishAdminVideo).mockResolvedValueOnce({
      ok: false,
      error: { message: errorMessage, code: 'VIDEO_NOT_READY_FOR_PUBLICATION' }
    });

    // Mock current status check: it already has the same error
    mockPrisma.video.findUnique.mockResolvedValueOnce({
      publishAfterAssetReadyError: errorMessage
    });

    await attemptPublishAfterAssetReady(videoId, mockCtx);

    // Should NOT update and NOT record audit event
    expect(mockPrisma.video.update).not.toHaveBeenCalled();
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });

  it('should record audit log if error message changes', async () => {
    const videoId = 'video-123';
    const oldError = 'Old error';
    const newError = 'New error';

    mockPrisma.video.findUnique.mockResolvedValueOnce({
      id: videoId,
      creatorId: 'main-channel-id',
      status: 'DRAFT',
      publishAfterAssetReady: true,
      publishAfterAssetReadyCompletedAt: null,
      publishAfterAssetReadyVisibility: 'PUBLISHED',
    });

    vi.mocked(publishAdminVideo).mockResolvedValueOnce({
      ok: false,
      error: { message: newError, code: 'VIDEO_NOT_READY_FOR_PUBLICATION' }
    });

    mockPrisma.video.findUnique.mockResolvedValueOnce({
      publishAfterAssetReadyError: oldError
    });

    await attemptPublishAfterAssetReady(videoId, mockCtx);

    expect(mockPrisma.video.update).toHaveBeenCalledTimes(1);
    expect(recordAuditEvent).toHaveBeenCalledTimes(1);
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'VIDEO_PUBLISH_AFTER_ASSET_READY_FAILED',
      metadata: expect.objectContaining({ error: newError })
    }), expect.anything());
  });
});

describe('attemptPublishAfterAssetReady is readiness-driven', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.video.findFirst.mockResolvedValue(readyRouteVideo);
  });

  it('publishes as soon as a READY active playback route exists, whoever triggered it', async () => {
    const videoId = 'video-xyz';
    mockPrisma.video.findUnique.mockResolvedValue({
      id: videoId,
      creatorId: 'main-channel-id',
      status: 'DRAFT',
      publishAfterAssetReady: true,
      publishAfterAssetReadyCompletedAt: null,
      publishAfterAssetReadyVisibility: 'PUBLISHED',
    });
    vi.mocked(publishAdminVideo).mockResolvedValue({ ok: true } as any);

    await attemptPublishAfterAssetReady(videoId, mockCtx, 'self_hls');

    expect(publishAdminVideo).toHaveBeenCalledWith(videoId, mockCtx, { onlyIfAutoPublishPending: true });
    expect(recordAuditEvent).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'VIDEO_PUBLISH_AFTER_ASSET_READY_COMPLETED',
      metadata: expect.objectContaining({ triggeredByProvider: 'self_hls' }),
    }));
  });

  it('publishes a non-main creator video using the creator relation as channel context', async () => {
    const creatorCtx = { ...mockCtx, channelId: 'creator-channel-2' };
    mockPrisma.video.findUnique.mockResolvedValue({
      id: 'video-creator-2', creatorId: 'creator-channel-2', status: 'DRAFT',
      publishAfterAssetReady: true, publishAfterAssetReadyCompletedAt: null,
      publishAfterAssetReadyVisibility: 'PUBLISHED',
    });
    vi.mocked(publishAdminVideo).mockResolvedValue({ ok: true } as any);

    await expect(attemptPublishAfterAssetReady('video-creator-2', creatorCtx)).resolves.toBe('published');
    expect(publishAdminVideo).toHaveBeenCalledWith('video-creator-2', creatorCtx, { onlyIfAutoPublishPending: true });
    expect(mockPrisma.video.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { id: 'video-creator-2', creatorId: 'creator-channel-2' } }));
  });

  it('refuses a suspended channel and does not report publication success', async () => {
    const channelCtx = { ...mockCtx, channelId: 'creator-channel-2' };
    mockPrisma.video.findUnique.mockResolvedValue({
      id: 'video-suspended', creatorId: 'creator-channel-2', status: 'DRAFT',
      publishAfterAssetReady: true, publishAfterAssetReadyCompletedAt: null,
      publishAfterAssetReadyVisibility: 'PUBLISHED',
    });
    const { MainChannelService } = await import('../../lib/modules/channel');
    vi.mocked(MainChannelService.getRequired).mockResolvedValueOnce({ id: 'creator-channel-2', status: 'SUSPENDED', deletedAt: null } as any);

    await expect(attemptPublishAfterAssetReady('video-suspended', channelCtx)).resolves.toBe('refused');
    expect(publishAdminVideo).not.toHaveBeenCalled();
  });

  it('does NOT publish while no active playback route is ready yet', async () => {
    const videoId = 'video-not-ready';
    mockPrisma.video.findUnique.mockResolvedValue({
      id: videoId,
      status: 'DRAFT',
      publishAfterAssetReady: true,
      publishAfterAssetReadyCompletedAt: null,
    });
    mockPrisma.video.findFirst.mockResolvedValue(noRouteVideo); // nothing playable yet

    await attemptPublishAfterAssetReady(videoId, mockCtx);

    expect(publishAdminVideo).not.toHaveBeenCalled();
  });
});

describe('attemptPublishAfterAssetReady target visibility (A01)', () => {
  const videoId = 'video-vis';
  const pending = (extra: object = {}) => ({
    id: videoId,
    creatorId: 'main-channel-id',
    status: 'DRAFT',
    publishAfterAssetReady: true,
    publishAfterAssetReadyCompletedAt: null,
    publishAfterAssetReadyError: null,
    ...extra,
  });

  beforeEach(() => {
    vi.clearAllMocks();
    mockPrisma.video.findFirst.mockResolvedValue(readyRouteVideo);
    mockPrisma.appSetting.findUnique.mockResolvedValue(null);
    mockPrisma.video.update.mockResolvedValue({});
    vi.mocked(publishAdminVideo).mockResolvedValue({ ok: true } as any);
    vi.mocked(unlistAdminVideo).mockResolvedValue({ ok: true } as any);
  });

  it('typed UNLISTED goes through unlist and never through publish', async () => {
    mockPrisma.video.findUnique.mockResolvedValue(pending({ publishAfterAssetReadyVisibility: 'UNLISTED' }));
    await attemptPublishAfterAssetReady(videoId, mockCtx);
    expect(unlistAdminVideo).toHaveBeenCalledWith(videoId, mockCtx, { onlyIfAutoPublishPending: true });
    expect(publishAdminVideo).not.toHaveBeenCalled();
  });

  it('typed PUBLISHED publishes', async () => {
    mockPrisma.video.findUnique.mockResolvedValue(pending({ publishAfterAssetReadyVisibility: 'PUBLISHED' }));
    await attemptPublishAfterAssetReady(videoId, mockCtx);
    expect(publishAdminVideo).toHaveBeenCalledWith(videoId, mockCtx, { onlyIfAutoPublishPending: true });
    expect(unlistAdminVideo).not.toHaveBeenCalled();
  });

  it('no data at all stops the publication, records why and never publishes', async () => {
    mockPrisma.video.findUnique.mockResolvedValue(pending({ publishAfterAssetReadyVisibility: null }));
    await attemptPublishAfterAssetReady(videoId, mockCtx);
    expect(publishAdminVideo).not.toHaveBeenCalled();
    expect(unlistAdminVideo).not.toHaveBeenCalled();
    expect(mockPrisma.video.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: videoId },
      data: { publishAfterAssetReadyError: expect.stringContaining('wstrzymana') },
    }));
  });

  it('an unknown typed value is treated as no data (not as PUBLISHED)', async () => {
    mockPrisma.video.findUnique.mockResolvedValue(pending({ publishAfterAssetReadyVisibility: 'PUBLIC' }));
    await attemptPublishAfterAssetReady(videoId, mockCtx);
    expect(publishAdminVideo).not.toHaveBeenCalled();
    expect(unlistAdminVideo).not.toHaveBeenCalled();
  });

  it('legacy job (column NULL) with the old AppSetting UNLISTED row is finished as UNLISTED', async () => {
    mockPrisma.video.findUnique.mockResolvedValue(pending());
    mockPrisma.appSetting.findUnique.mockResolvedValue({ value: 'UNLISTED' });
    await attemptPublishAfterAssetReady(videoId, mockCtx);
    expect(mockPrisma.appSetting.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { key: `video_ready_visibility:${videoId}` } }));
    expect(unlistAdminVideo).toHaveBeenCalledWith(videoId, mockCtx, { onlyIfAutoPublishPending: true });
    expect(publishAdminVideo).not.toHaveBeenCalled();
  });

  it('a failing legacy lookup postpones the publication instead of publishing', async () => {
    mockPrisma.video.findUnique.mockResolvedValue(pending());
    mockPrisma.appSetting.findUnique.mockRejectedValue(new Error('db down'));
    await attemptPublishAfterAssetReady(videoId, mockCtx);
    expect(publishAdminVideo).not.toHaveBeenCalled();
    expect(unlistAdminVideo).not.toHaveBeenCalled();
  });
});

describe('requestPublishAfterAssetReady (A01)', () => {
  const txPrisma: any = {
    video: { findUnique: vi.fn(), update: vi.fn() },
    $transaction: vi.fn((cb: any) => cb(txPrisma)),
  };
  const ctx: any = { prisma: txPrisma, actor: { type: 'admin', userId: 'admin-id' } };

  beforeEach(() => {
    vi.clearAllMocks();
    txPrisma.video.findUnique.mockResolvedValue({ id: 'v1', status: 'DRAFT', publishAfterAssetReady: false, publishAfterAssetReadyCompletedAt: null });
    txPrisma.video.update.mockResolvedValue({});
  });

  it('writes the target visibility in the same update as the flag', async () => {
    await requestPublishAfterAssetReady('v1', ctx, 'UNLISTED');
    expect(txPrisma.video.update).toHaveBeenCalledTimes(1);
    expect(txPrisma.video.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ publishAfterAssetReady: true, publishAfterAssetReadyVisibility: 'UNLISTED' }),
    }));
  });

  it('a failed write aborts the request (error propagates, nothing swallowed)', async () => {
    txPrisma.video.update.mockRejectedValue(new Error('write failed'));
    await expect(requestPublishAfterAssetReady('v1', ctx, 'UNLISTED')).rejects.toThrow('write failed');
  });
});
