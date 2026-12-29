/** @vitest-environment jsdom */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, within } from '@testing-library/react';
import React from 'react';
import { CommentItem } from '@/app/components/comments/components/CommentItem';
import { AuthorBadge } from '@/app/components/comments/components/AuthorBadge';
import type { CommentView } from '@/app/components/comments/types';
import type { CommentAuthorBadgeDto } from '@/lib/modules/comments/domain/comment-frontend.dto';

vi.mock('@/app/hooks/useToast', () => ({ useToast: () => vi.fn() }));

function commentBy(badges: CommentAuthorBadgeDto[], name = 'Jurek'): CommentView {
  return {
    id: 'c1',
    videoId: 'v1',
    parentId: null,
    text: 'Hej',
    status: 'VISIBLE',
    author: { id: 'a1', displayName: name, username: null, imageUrl: '/api/avatars/a1?v=1', badges },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    editedAt: null,
    deletedAt: null,
    deletedReason: null,
    pinnedAt: null,
    likesCount: 0,
    repliesCount: 0,
    viewerReaction: null,
    viewerCanEdit: false,
    viewerCanDelete: false,
    viewerCanReport: false,
    viewerCanModerate: false,
    viewerCanPin: false,
    isPinned: false,
    isHearted: false,
    repliesPreview: [],
  };
}
const noop = () => {};
const renderItem = (comment: CommentView, language: 'pl' | 'en' = 'pl', isReply = false) =>
  render(
    <CommentItem
      comment={comment}
      userProfile={null}
      language={language}
      t={{}}
      canComment={false}
      onLike={noop}
      onDislike={noop}
      onReply={noop}
      onDelete={noop}
      onPin={noop}
      onEdit={noop}
      onReport={noop}
      isReactionPending={false}
      isReply={isReply}
    />,
  );

describe('comment badges under the avatar', () => {
  afterEach(() => cleanup());

  it('the creator pill sits in the avatar column, not next to the name', () => {
    renderItem(commentBy(['ADMIN', 'AUTHOR']));
    const pill = screen.getByText('Twórca');
    const avatarColumn = pill.closest('[data-badge-slot]')!.parentElement as HTMLElement;
    expect(avatarColumn).toContainElement(screen.getByAltText('Jurek'));
    const nameLine = screen.getByText('Jurek').parentElement as HTMLElement;
    expect(avatarColumn).toContainElement(pill);
    expect(nameLine).not.toContainElement(pill);
  });

  it('the VIP pill is yellow with dark ink, reads "Premium" in every language and has a localized accessible name', () => {
    renderItem(commentBy(['VIP']));
    const pill = screen.getByText('Premium');
    expect(pill).toHaveAttribute('aria-label', 'Użytkownik Premium');
    expect(pill).toHaveAttribute('title', 'Użytkownik Premium');
    expect(pill.className).toContain('bg-[var(--chan-amber-bright)]');
    expect(pill.className).toContain('text-[#14110a]');
    expect(screen.getByRole('img', { name: 'Użytkownik Premium' })).toBe(pill);
    cleanup();
    renderItem(commentBy(['VIP']), 'en');
    expect(screen.getByText('Premium')).toHaveAttribute('aria-label', 'Premium user');
  });

  it('VIP gets an amber ring like the creator ring (same width and offset, also in replies); the creator ring wins', () => {
    const ringOf = () => (screen.getByAltText('Jurek').closest('[class*="ring-offset-2"]') as HTMLElement | null)?.className ?? '';
    renderItem(commentBy(['VIP']));
    expect(ringOf()).toContain('ring-2');
    expect(ringOf()).toContain('ring-[var(--chan-amber-bright)]');
    expect(ringOf()).not.toContain('ring-[var(--chan-blue)]');
    cleanup();
    renderItem(commentBy(['VIP']), 'pl', true);
    expect(ringOf()).toContain('ring-[var(--chan-amber-bright)]');
    cleanup();
    renderItem(commentBy(['AUTHOR']));
    const creatorRing = ringOf();
    cleanup();
    renderItem(commentBy(['AUTHOR', 'VIP']));
    expect(ringOf()).toBe(creatorRing);
    expect(ringOf()).not.toContain('amber');
    cleanup();
    renderItem(commentBy([]));
    expect(ringOf()).toBe('');
  });

  it('VIP is under the avatar', () => {
    renderItem(commentBy(['VIP']));
    const avatar = screen.getByAltText('Jurek');
    const column = screen.getByText('Premium').closest('[data-badge-slot]')!.parentElement as HTMLElement;
    expect(column).toContainElement(avatar);
  });

  it('a creator who is also VIP shows ONE pill, "Twórca" (the more important), so the column never grows', () => {
    renderItem(commentBy(['ADMIN', 'AUTHOR', 'VIP']));
    expect(screen.getByText('Twórca')).toBeInTheDocument();
    expect(screen.queryByText('VIP')).not.toBeInTheDocument();
    expect(document.querySelectorAll('[data-badge]')).toHaveLength(1);
  });

  it('a plain user, an admin and an old PATRON payload get no pill at all', () => {
    const badgeSets: CommentAuthorBadgeDto[][] = [[], ['ADMIN'], ['PATRON' as unknown as CommentAuthorBadgeDto]];
    for (const badges of badgeSets) {
      renderItem(commentBy(badges));
      expect(document.querySelectorAll('[data-badge]')).toHaveLength(0);
      cleanup();
    }
  });

  it('replies use the same pill and labels as comments', () => {
    renderItem(commentBy(['VIP']), 'pl', true);
    expect(screen.getByText('Premium').className).toContain('text-[9.75px]');
    cleanup();
    renderItem(commentBy(['AUTHOR']), 'pl', true);
    expect(screen.getByText('Twórca').className).toContain('text-[9.75px]');
  });

  it('one and two lines of text keep the actions on the badge line, in comments and in replies', () => {
    const parts = () => {
      const text = document.querySelector('p.whitespace-pre-wrap') as HTMLElement;
      const actions = [...text.parentElement!.children].find((el) => el.className.includes('-ml-2')) as HTMLElement;
      return { text: text.className, actions: actions.className };
    };
    renderItem(commentBy(['VIP']));
    expect(parts().text).toContain('min-h-[37px]');
    expect(parts().actions).toContain('-mt-[4.875px]');
    cleanup();
    renderItem(commentBy(['VIP']), 'pl', true);
    expect(parts().text).toContain('min-h-[37px]');
    expect(parts().actions).toContain('-mt-[4.875px]');
  });

  it('a reply shows the short age, so the name keeps its room', () => {
    // A fixed midday: the short form counts calendar units, so just after midnight 2 hours read as "1 day".
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-06-15T12:00:00Z'));
    const twoHoursAgo = new Date(Date.now() - 2 * 3600 * 1000).toISOString();
    renderItem({ ...commentBy(['VIP']), createdAt: twoHoursAgo }, 'pl', true);
    expect(document.querySelector('time')!.textContent).toBe('2 godz. temu');
    cleanup();
    renderItem({ ...commentBy(['VIP']), createdAt: twoHoursAgo });
    expect(document.querySelector('time')!.textContent).toContain('2 godziny temu');
    vi.useRealTimers();
  });

  it('the pill reserves its own height in the avatar column and never widens it', () => {
    renderItem(commentBy(['VIP']));
    const pill = screen.getByText('Premium');
    const slot = pill.parentElement!.parentElement as HTMLElement;
    expect(slot.className).toContain('w-[41px]');
    expect(slot.className).toContain('md:w-11');
    expect(pill.parentElement!.className).toContain('absolute');
  });

  it('a long nick stays in its own truncating element and the pill is not inside it', () => {
    renderItem(commentBy(['VIP'], 'Bardzo Długi Nick Który Się Nie Mieści W Jednym Wierszu'));
    const name = screen.getByText('Bardzo Długi Nick Który Się Nie Mieści W Jednym Wierszu');
    expect(name.className).toContain('truncate');
    expect(name).not.toContainElement(screen.getByText('Premium'));
  });

  it('VIP and creator pills share one shape (only the colours differ) and neither has a border, ring or outline', () => {
    const { container } = render(
      <>
        <AuthorBadge kind="AUTHOR" language="pl" />
        <AuthorBadge kind="VIP" language="pl" />
        <AuthorBadge kind="BASE" language="pl" />
      </>,
    );
    const [creator, vip, base] = [...container.querySelectorAll('[data-badge]')].map((el) => el.className.split(' '));
    const shape = (list: string[]) => list.filter((c) => !/^(bg-|text-\[var|text-white$|text-\[#14110a)/.test(c)).sort();
    expect(shape(vip)).toEqual(shape(creator));
    expect(shape(base)).toEqual(shape(creator));
    for (const list of [creator, vip, base]) expect(list.join(' ')).not.toMatch(/border|ring|outline|shadow/);
    expect(creator.join(' ')).toContain('bg-[linear-gradient(135deg,#050505,#2b2f38)]');
    expect(vip.join(' ')).toContain('bg-[var(--chan-amber-bright)]');
  });

  it('BASE ("Normik" / "Base"): grey pill in the same shape, grey avatar ring, one pill only', () => {
    renderItem(commentBy(['BASE']));
    const pill = screen.getByText('Normik');
    expect(pill).toHaveAttribute('data-badge', 'base');
    expect(pill.className).toContain('bg-[var(--cm-gray-14)]');
    expect(pill.className).toContain('text-[var(--chan-muted-2)]');
    const ring = screen.getByAltText('Jurek').closest('[class*="ring-offset-2"]') as HTMLElement;
    expect(ring.className).toContain('ring-2');
    expect(ring.className).toContain('ring-[var(--chan-muted)]');
    cleanup();
    renderItem(commentBy(['BASE']), 'en');
    expect(screen.getByText('Base')).toBeInTheDocument();
    cleanup();
    renderItem(commentBy(['BASE']), 'pl', true);
    expect(screen.getByText('Normik').className).toContain('text-[9.75px]');
    cleanup();
    renderItem(commentBy(['VIP', 'BASE']));
    expect(document.querySelectorAll('[data-badge]')).toHaveLength(1);
    expect(screen.getByText('Premium')).toBeInTheDocument();
    cleanup();
    renderItem(commentBy(['AUTHOR', 'VIP', 'BASE']));
    expect(screen.getByText('Twórca')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-badge]')).toHaveLength(1);
  });

  it('AuthorBadge works alone for both kinds', () => {
    const { container } = render(
      <>
        <AuthorBadge kind="AUTHOR" language="en" />
        <AuthorBadge kind="VIP" language="en" />
      </>,
    );
    expect(within(container).getByText('Creator')).toBeInTheDocument();
    expect(within(container).getByText('Premium')).toBeInTheDocument();
  });
});
