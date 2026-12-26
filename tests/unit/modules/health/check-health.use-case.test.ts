import { MainChannelService } from "@/lib/modules/channel";
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { checkHealth, resetHealthPing } from '@/lib/modules/health';
import { createAppContext } from '@/lib/modules/shared/app-context';

vi.mock("@/lib/modules/channel", () => ({
  MainChannelService: { getOptional: vi.fn(), getRequired: vi.fn() },
  MainChannelPolicy: { isPubliclyVisible: (c: { status?: string }) => c.status === 'ACTIVE' || c.status === 'LIMITED' },
  publiclyVisibleChannelWhere: () => ({ status: { in: ['ACTIVE', 'LIMITED'] }, deletedAt: null }),
}));

describe('checkHealth Use Case', () => {
  const mockPrisma = {
    $queryRaw: vi.fn().mockResolvedValue([{ 1: 1 }]),
    creator: {
      findFirst: vi.fn(),
    },
    video: {
      count: vi.fn(),
      findFirst: vi.fn(),
    },
  };

  beforeEach(() => {
    vi.clearAllMocks();
    resetHealthPing();
    process.env.HEALTHCHECK_TOKEN = 'test-token';
    vi.mocked(MainChannelService.getOptional).mockResolvedValue({ id: 'main-channel-id', status: 'ACTIVE' } as any);
  });

  const ctx = createAppContext({
    prisma: mockPrisma as any,
    actor: { type: 'guest' },
  });

  it('returns simple ok if token is missing or incorrect', async () => {
    const result = await checkHealth(ctx, null);
    expect(result).toEqual({ ok: true });
    await checkHealth(ctx, 'wrong');
    // Anybody may call it, so one database answer is shared for a few seconds.
    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1);
  });

  it('says not ok, and nothing more, when the database is down', async () => {
    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('connection refused'));
    expect(await checkHealth(ctx, null)).toEqual({ ok: false });
  });

  it('says not ok when the database hangs', async () => {
    vi.useFakeTimers();
    mockPrisma.$queryRaw.mockReturnValueOnce(new Promise(() => {}));
    const result = checkHealth(ctx, null);
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await result).toEqual({ ok: false });
    vi.useRealTimers();
  });

  it('returns full health info if token is correct', async () => {
    mockPrisma.creator.findFirst.mockResolvedValue({ id: 'creator-1' });
    mockPrisma.video.count.mockResolvedValue(10);
    mockPrisma.video.findFirst.mockResolvedValue({ id: 'video-1' });

    const result = await checkHealth(ctx, 'test-token');

    expect(result.ok).toBe(true);
    expect(result.database).toBe('ok');
    expect(result.content?.allVideosCount).toBe(10);
    expect(mockPrisma.$queryRaw).toHaveBeenCalled();
  });
});
