/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import React from 'react';
import type { AccessTier, VideoStatus } from '@prisma/client';
import Hero from '@/app/components/Hero';
import type { PublicVideoDTO } from '@/app/types/video';
import { txFor } from "../i18n/mock-language";

const mockUseAuth = vi.fn(() => ({ userId: 'user_123' as string | null }));
vi.mock('@/lib/auth/react', () => ({
  useAuth: () => mockUseAuth(),
}));

const mockOpenAuthModal = vi.fn();
vi.mock('@/app/components/auth/AuthModalProvider', () => ({
  useAuthModal: () => ({ open: mockOpenAuthModal, close: vi.fn(), isOpen: false }),
}));

const mockReplace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: mockReplace, refresh: vi.fn() }),
  usePathname: () => '/pl',
  useSearchParams: () => new URLSearchParams('v=video-1'),
}));

vi.mock('@/app/components/LanguageContext', () => ({
  useLanguage: () => ({
    language: 'pl', tx: txFor('pl'),
    t: { noDescription: 'Brak opisu', comments: 'Komentarze', videosTab: 'Filmy' },
  }),
}));

vi.mock('@/app/hooks/useToast', () => ({
  useToast: () => vi.fn(),
}));

vi.mock('@/lib/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

vi.mock('@/app/components/PremiumWrapper', () => ({
  default: () => <div>player-stub</div>,
}));

vi.mock('@/app/components/SubscribeButton', () => ({
  default: () => <button type="button">subscribe-stub</button>,
}));

vi.mock('@/app/components/ShareButton', () => ({
  default: () => <button type="button">share-stub</button>,
}));

const video = {
  id: 'video_1',
  slug: 'video-1',
  title: 'Test Video',
  tier: 'PUBLIC' as AccessTier,
  status: 'PUBLISHED' as VideoStatus,
  views: 0,
  likesCount: 0,
  dislikesCount: 0,
  isMainFeatured: false,
  creator: { id: 'creator_1', name: 'Creator', slug: 'creator', subscribersCount: 0 },
} as unknown as PublicVideoDTO;

describe('Hero "Premium" (support) button', () => {
  let dispatchSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    // resetAllMocks puts mockUseAuth back on its vi.fn(impl) default (signed in), so a test that switches to a guest
    // with mockReturnValue does not leak into the next one.
    vi.resetAllMocks();
    dispatchSpy = vi.spyOn(window, 'dispatchEvent');
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('dispatches polutek:open-patron for a signed-in click without any router navigation', () => {
    render(<Hero video={video} />);

    const button = screen.getByRole('button', { name: /kup se premium/i });
    fireEvent.click(button);

    const dispatchedEvents = dispatchSpy.mock.calls
      .map(([event]: [Event]): Event => event)
      .filter((event: Event) => event.type === 'polutek:open-patron');
    expect(dispatchedEvents).toHaveLength(1);

    // A router navigation re-rendered the whole page on the server and flashed the
    // route's loading screen; the event alone reveals the donation box.
    expect(mockReplace).not.toHaveBeenCalled();
  });

  it('opens the sign-in modal instead, without dispatching anything, for a signed-out click', () => {
    // mockReturnValue (not -Once): Hero re-renders several times from its own mount
    // effects (setMounted, setLocalViewsCount, etc.), each calling useAuth() again —
    // a one-shot override would only cover the first render.
    mockUseAuth.mockReturnValue({ userId: null });
    render(<Hero video={video} />);

    const button = screen.getByRole('button', { name: /kup se premium/i });
    fireEvent.click(button);

    expect(mockOpenAuthModal).toHaveBeenCalledWith('sign-in');
    const dispatchedEvents = dispatchSpy.mock.calls
      .map(([event]: [Event]): Event => event)
      .filter((event: Event) => event.type === 'polutek:open-patron');
    expect(dispatchedEvents).toHaveLength(0);
    expect(mockReplace).not.toHaveBeenCalled();
  });

  const patron = { initialPremiumPassUserId: 'user_123', initialHasActivePremiumPass: true };

  it('with tips off (the default) shows a patron a non-clickable "Masz Premium", no tip button', () => {
    mockUseAuth.mockReturnValue({ userId: 'user_123' });
    render(<Hero video={video} {...patron} />);

    const status = screen.getByTestId('premium-active');
    expect(status.tagName).toBe('DIV');
    expect(status).toHaveTextContent('Masz Premium');
    expect(screen.queryByRole('button', { name: /napiwkuj|premium/i })).toBeNull();
    expect(screen.queryByText('Napiwkuj')).toBeNull();

    dispatchSpy.mockClear();
    fireEvent.click(status);
    expect(dispatchSpy.mock.calls.map(([event]: [Event]) => event.type).filter((type: string) => type.startsWith('polutek:open'))).toEqual([]);
  });

  it('with tips on shows a patron the tip button that opens the tip gate', () => {
    mockUseAuth.mockReturnValue({ userId: 'user_123' });
    render(<Hero video={video} {...patron} tipsEnabled />);

    fireEvent.click(screen.getByRole('button', { name: 'Napiwkuj' }));
    expect(dispatchSpy.mock.calls.map(([event]: [Event]) => event.type)).toContain('polutek:open-support');
    expect(screen.queryByTestId('premium-active')).toBeNull();
  });
});
