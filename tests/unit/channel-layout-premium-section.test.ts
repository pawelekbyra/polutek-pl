import { describe, expect, it, vi, beforeEach } from 'vitest';

const findMany = vi.fn();
const premiumPassViewerFacts = vi.fn();

vi.mock('@/lib/prisma', () => ({ prisma: { user: { findUnique: vi.fn() }, video: { findMany } } }));
vi.mock('@/lib/modules/channel/application/main-channel.service', () => ({
  MainChannelService: { getRequired: vi.fn().mockResolvedValue({ id: 'creator-1' }) },
}));
vi.mock('@/lib/modules/patron-zone', () => ({ premiumPassViewerFacts }));

const DAY = 86_400_000;

function video(slug: string, tier: string, extra: Record<string, unknown> = {}) {
  return {
    id: slug, slug, title: slug, titleEn: null, thumbnailUrl: '/thumb.jpg', tier, status: 'PUBLISHED', duration: null, views: 0,
    publishedAt: new Date(Date.now() - 10 * DAY), premiereAt: null, sidebarOrder: 0, createdAt: new Date(Date.now() - 10 * DAY),
    creatorId: 'creator-1', creator: { id: 'creator-1', name: 'Creator', slug: 'creator' }, ...extra,
  };
}

/** The panel groups by access level: PUBLIC, signed-in only, PREMIUM (pass), coming soon. A premium video is never "Dla zalogowanych". */
describe('ChannelLayoutService PREMIUM section', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    findMany.mockResolvedValue([
      video('open', 'PUBLIC'),
      video('members', 'LOGGED_IN'),
      video('prem', 'LOGGED_IN'),
      video('prem-public-tier', 'PUBLIC'),
      video('soon', 'LOGGED_IN', { premiereAt: new Date(Date.now() + 5 * DAY) }),
    ]);
  });

  const listedSlugs = ['prem', 'prem-public-tier', 'soon'];
  const withPass = (hasActivePass: boolean) =>
    premiumPassViewerFacts.mockResolvedValue({
      isPremium: (v: { slug?: string | null }) => v.slug === 'prem' || v.slug === 'prem-public-tier',
      isListed: (v: { slug?: string | null }) => listedSlugs.includes(v.slug ?? ''),
      hasActivePass,
    });
  const walled = (layout: Awaited<ReturnType<typeof layoutFor>>) =>
    layout.sections.flatMap((s) => s.items).filter((i) => i.premiumWall).map((i) => i.id).sort();

  async function layoutFor(userId: string | null) {
    const { ChannelLayoutService } = await import('@/lib/modules/channel/application/channel-layout.service');
    return ChannelLayoutService.getSidebarLayout(userId);
  }
  const ids = (layout: Awaited<ReturnType<typeof layoutFor>>, type: string) => layout.sections.find((s) => s.type === type)?.items.map((i) => i.id);

  it('guest: premium has its own section, locked, and is in neither the public nor the signed-in section', async () => {
    withPass(false);
    const layout = await layoutFor(null);
    expect(layout.sections.map((s) => s.type)).toEqual(['FREE', 'LOGGED_IN', 'PREMIUM', 'UPCOMING']);
    expect(ids(layout, 'FREE')).toEqual(['open']);
    expect(ids(layout, 'LOGGED_IN')).toEqual(['members']);
    expect(ids(layout, 'PREMIUM')?.sort()).toEqual(['prem', 'prem-public-tier']);
    const premium = layout.sections.find((s) => s.type === 'PREMIUM')!;
    expect(premium.title).toBe('Premium');
    expect(premium.items.every((i) => i.isLocked && i.premium === true)).toBe(true);
    expect(layout.sections.find((s) => s.type === 'LOGGED_IN')!.items.every((i) => i.isLocked)).toBe(true);
  });

  it('signed in without a pass: the signed-in video is open, premium stays locked in the PREMIUM section', async () => {
    withPass(false);
    const layout = await layoutFor('user-1');
    expect(ids(layout, 'LOGGED_IN')).toEqual(['members']);
    expect(layout.sections.find((s) => s.type === 'LOGGED_IN')!.items[0]!.isLocked).toBe(false);
    expect(layout.sections.find((s) => s.type === 'PREMIUM')!.items.every((i) => i.isLocked)).toBe(true);
  });

  it('PREMIUM wall flag: signed in without a pass gets it on premium videos and the premium premiere, admin too', async () => {
    withPass(false);
    expect(walled(await layoutFor('user-1'))).toEqual(['prem', 'prem-public-tier', 'soon']);
    const { ChannelLayoutService } = await import('@/lib/modules/channel/application/channel-layout.service');
    const admin = await ChannelLayoutService.getSidebarLayout('admin-1', undefined, { isStaff: true });
    expect(walled(admin)).toEqual(['prem', 'prem-public-tier', 'soon']);
  });

  it('PREMIUM wall flag: never for a guest (sign-in wall) or a Premium holder; the premiere stays locked', async () => {
    withPass(false);
    expect(walled(await layoutFor(null))).toEqual([]);
    withPass(true);
    const holder = await layoutFor('user-1');
    expect(walled(holder)).toEqual([]);
    expect(holder.sections.find((s) => s.type === 'UPCOMING')!.items[0]!.isLocked).toBe(true);
  });

  it('signed in with an active pass: premium videos are open', async () => {
    withPass(true);
    const layout = await layoutFor('user-1');
    expect(ids(layout, 'LOGGED_IN')).toEqual(['members']);
    expect(layout.sections.find((s) => s.type === 'PREMIUM')!.items.every((i) => !i.isLocked)).toBe(true);
  });

  it('patron zone invisible to the viewer: no PREMIUM section, nothing changes for the two tier sections', async () => {
    premiumPassViewerFacts.mockResolvedValue(null);
    const layout = await layoutFor('user-1');
    expect(layout.sections.map((s) => s.type)).toEqual(['FREE', 'LOGGED_IN', 'UPCOMING']);
    expect(ids(layout, 'LOGGED_IN')?.sort()).toEqual(['members', 'prem']);
  });

  it('empty sections are not listed (no premium videos, no signed-in videos)', async () => {
    withPass(false);
    findMany.mockResolvedValue([video('open', 'PUBLIC'), video('prem', 'LOGGED_IN')]);
    const layout = await layoutFor(null);
    expect(layout.sections.map((s) => s.type)).toEqual(['FREE', 'PREMIUM']);
  });

  it('the "More" page of the PREMIUM section is served on its own', async () => {
    withPass(false);
    const { ChannelLayoutService } = await import('@/lib/modules/channel/application/channel-layout.service');
    const layout = await ChannelLayoutService.getSidebarLayout(null, undefined, {}, { section: 'PREMIUM', offset: 1, limit: 1 });
    expect(layout.sections).toHaveLength(1);
    expect(layout.sections[0]!.items).toHaveLength(1);
    expect(layout.sections[0]!.total).toBe(2);
  });
});
