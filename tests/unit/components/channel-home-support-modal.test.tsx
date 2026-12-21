/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, cleanup, act, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import ChannelHome from '@/app/components/ChannelHome';
import type { PublicVideoDTO } from '@/app/types/video';
import { txFor } from "../i18n/mock-language";

const mocks = vi.hoisted(() => ({ search: '', passState: 'active' as 'active' | 'none' }));

// Control the server re-check of the viewer's own pass; the server's tips switch arrives as the tipsEnabled prop.
vi.mock('@/app/components/premium-pass/usePremiumPass', () => ({
  fetchPassStatus: async () => ({ offer: {}, pass: { state: mocks.passState } }),
}));

vi.mock('next/navigation', () => ({ useSearchParams: () => new URLSearchParams(mocks.search) }));
vi.mock('next/dynamic', () => ({
  // Resolve the dynamically imported SupportModal synchronously in tests.
  default: (loader: () => Promise<unknown>) => {
    const src = loader.toString();
    if (src.includes('SupportModal')) {
      const SupportModalStub = (props: { onClose: () => void }) => (
        <div data-testid="support-modal">
          support-modal-stub
          <button type="button" onClick={props.onClose}>close-support</button>
        </div>
      );
      return SupportModalStub;
    }
    const Empty = () => null;
    return Empty;
  },
}));
vi.mock('@/app/components/preload/AppPreloadProvider', () => ({
  AppPreloadProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAppPreload: () => ({ warmVideo: vi.fn(), selectVideo: vi.fn() }),
}));
vi.mock('@/app/components/preload/PreloadProgressBar', () => ({ PreloadProgressBar: () => null }));
vi.mock('@/components/skeletons', () => ({ CommentLoadingSkeleton: () => null }));
vi.mock('@/app/components/comments/EmbeddedComments', () => ({ default: () => null }));
vi.mock('@/app/components/channel/SidebarPlaylist', () => ({ SidebarPlaylist: () => null }));
vi.mock('@/app/components/channel/SidebarTipGate', () => ({
  SidebarTipGate: (props: { onStart: (amount: number, currency: string) => void; tipsOff?: boolean }) => (
    <button data-tips-off={String(Boolean(props.tipsOff))} onClick={() => props.onStart(25, 'PLN')}>tip-gate-stub</button>
  ),
}));
vi.mock('@/app/components/Hero', () => ({ default: () => <div>hero-stub</div> }));
vi.mock('@/app/components/LanguageContext', () => ({
  useLanguage: () => ({ language: 'pl', tx: txFor('pl'), t: { comments: 'Komentarze', videosTab: 'Filmy' } }),
}));
vi.mock('@/app/hooks/useClientEnvironment', () => ({ useClientReady: () => true }));

const video = { id: 'video_1', slug: 'first', title: 'Video', tier: 'PUBLIC', status: 'PUBLISHED', views: 0 } as unknown as PublicVideoDTO;
const signedIn = { id: 'u', email: '', totalPaid: 0, hasActivePremiumPass: true };

describe('ChannelHome tip gate (SupportModal)', () => {
  beforeEach(() => {
    mocks.search = '';
    mocks.passState = 'active';
    window.scrollTo = vi.fn() as never;
    window.matchMedia = vi.fn().mockImplementation(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
  });
  afterEach(() => cleanup());

  it('opens the full-page support modal on polutek:open-support instead of switching tabs, and closes it', async () => {
    render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={signedIn} tipsEnabled />);
    expect(screen.queryByTestId('support-modal')).toBeNull();

    await act(async () => {
      window.dispatchEvent(new CustomEvent('polutek:open-support'));
      await Promise.resolve();
    });
    expect(screen.getByTestId('support-modal')).toBeInTheDocument();
    // The comments tab stays active: the gate is a modal, not a sidebar box to scroll to.
    expect(screen.getByTestId('mobile-videos-panel')).toHaveClass('hidden');

    fireEvent.click(screen.getByText('close-support'));
    expect(screen.queryByTestId('support-modal')).toBeNull();
  });

  it('opens the modal on load for a Stripe redirect return so its success screen can render', () => {
    mocks.search = 'success=true&payment_id=pay_1&redirect_status=succeeded';
    render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={signedIn} tipsEnabled />);
    expect(screen.getByTestId('support-modal')).toBeInTheDocument();
  });

  it('opens the modal on load for an external ?support=1 deep link, only for active-pass viewers', () => {
    mocks.search = 'support=1';
    const guest = render(<ChannelHome mainVideo={video} allVideos={[video]} tipsEnabled />);
    expect(screen.queryByTestId('support-modal')).toBeNull();
    guest.unmount();

    window.history.replaceState(null, '', '/?v=first&support=1');
    render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={signedIn} tipsEnabled />);
    expect(screen.getByTestId('support-modal')).toBeInTheDocument();
    // Stripped at once, so a refresh doesn't open the gate again; the open video stays.
    expect(window.location.search).toBe('?v=first');
  });

  it('does not open the tip checkout for a signed-in viewer without an active pass', async () => {
    mocks.passState = 'none';
    render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={{ ...signedIn, hasActivePremiumPass: false }} tipsEnabled />);
    await act(async () => {
      window.dispatchEvent(new CustomEvent('polutek:open-support'));
    });
    expect(screen.queryByTestId('support-modal')).toBeNull();
  });

  it.each(['support=1', 'success=true&payment_id=pay_1&redirect_status=succeeded'])(
    'is unreachable while tips are off (the default): neither the event nor ?%s opens it',
    async (search) => {
      mocks.search = search;
      render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={signedIn} />);
      await act(async () => {
        window.dispatchEvent(new CustomEvent('polutek:open-support'));
        await Promise.resolve();
      });
      expect(screen.queryByTestId('support-modal')).toBeNull();
    },
  );

  it('gives the playlist a tip gate for an active Premium viewer, also while tips are off (flagged as off)', () => {
    const premium = render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={signedIn} tipsEnabled />);
    expect(screen.getAllByText('tip-gate-stub').length).toBeGreaterThan(0);
    expect(screen.getAllByText('tip-gate-stub')[0]).toHaveAttribute('data-tips-off', 'false');
    // A card of its own under the playlist: one in the mobile playlist panel, one in the desktop column outside the playlist panel.
    expect(screen.getByTestId('mobile-videos-panel')).toContainElement(screen.getAllByText('tip-gate-stub')[0]);
    expect(document.querySelector('aside')).not.toContainElement(screen.getAllByText('tip-gate-stub')[1]);
    premium.unmount();

    const off = render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={signedIn} />);
    expect(screen.getAllByText('tip-gate-stub')[0]).toHaveAttribute('data-tips-off', 'true');
    fireEvent.click(screen.getAllByText('tip-gate-stub')[0]);
    // Even a stray start from the gate never opens the checkout while tips are off.
    expect(screen.queryByTestId('support-modal')).toBeNull();
    off.unmount();

    const freeOff = render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={{ ...signedIn, hasActivePremiumPass: false }} />);
    expect(screen.queryByText('tip-gate-stub')).toBeNull();
    freeOff.unmount();

    const free = render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={{ ...signedIn, hasActivePremiumPass: false }} tipsEnabled />);
    expect(screen.queryByText('tip-gate-stub')).toBeNull();
    free.unmount();

    render(<ChannelHome mainVideo={video} allVideos={[video]} tipsEnabled />);
    expect(screen.queryByText('tip-gate-stub')).toBeNull();
  });

  it('opens the tip checkout from the playlist gate', () => {
    render(<ChannelHome mainVideo={video} allVideos={[video]} userProfile={signedIn} tipsEnabled />);
    fireEvent.click(screen.getAllByText('tip-gate-stub')[0]);
    expect(screen.getByTestId('support-modal')).toBeInTheDocument();
  });
});
