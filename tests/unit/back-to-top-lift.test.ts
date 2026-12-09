import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FOOTER_LIFT_VAR, SITE_FOOTER_ATTR, footerLiftPx, syncFooterLift } from '@/app/components/comments/back-to-top-lift';

const wrapper = () => {
  const props: Record<string, string> = {};
  return { props, style: { setProperty: (name: string, value: string) => { props[name] = value; } } };
};

describe('footerLiftPx', () => {
  it('is 0 while the footer is below the fold or exactly at its edge', () => {
    expect(footerLiftPx(900, 800)).toBe(0);
    expect(footerLiftPx(800, 800)).toBe(0);
  });
  it('equals the visible footer height once it enters the viewport', () => {
    expect(footerLiftPx(700, 800)).toBe(100);
    expect(footerLiftPx(799.4, 800)).toBe(1);
  });
  it('is the whole footer height when scrolled to the very bottom, and ignores bad input', () => {
    expect(footerLiftPx(1170 - 88, 1170)).toBe(88);
    expect(footerLiftPx(Number.NaN, 800)).toBe(0);
    expect(footerLiftPx(100, Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe('syncFooterLift', () => {
  it('writes the lift as a CSS variable and returns it', () => {
    const w = wrapper();
    expect(syncFooterLift(w, { getBoundingClientRect: () => ({ top: 712 }) }, 800)).toBe(88);
    expect(w.props[FOOTER_LIFT_VAR]).toBe('88px');
  });
  it('resets to 0px when the footer is not visible or missing (e.g. no footer on the page)', () => {
    const w = wrapper();
    syncFooterLift(w, { getBoundingClientRect: () => ({ top: 2000 }) }, 800);
    expect(w.props[FOOTER_LIFT_VAR]).toBe('0px');
    syncFooterLift(w, null, 800);
    expect(w.props[FOOTER_LIFT_VAR]).toBe('0px');
  });
});

describe('back-to-top button wiring', () => {
  const embedded = readFileSync('app/components/comments/BackToTopButton.tsx', 'utf8');
  const host = readFileSync('app/components/comments/EmbeddedComments.tsx', 'utf8');
  it('the footer carries the marker the hook looks up', () => {
    expect(readFileSync('app/components/Footer.tsx', 'utf8')).toContain(SITE_FOOTER_ATTR);
  });
  it('the button wrapper follows the lift, keeps >= 16 px from the edges and keeps its a11y', () => {
    expect(embedded).toContain('useFooterLift(wrapperRef, visible)');
    expect(host).toContain('<BackToTopButton visible={showStickyHeader}');
    expect(embedded).toContain('calc(var(--footer-lift, 0px) + 16px)');
    expect(embedded).toContain('max(16px,env(safe-area-inset-bottom))');
    expect(embedded).toContain('right-4');
    expect(embedded).toContain('aria-label={label}');
    expect(host).toContain('tx("Wróć na górę strony", "Back to the top of the page")');
    expect(embedded).toContain('h-12 w-12');
  });
});
