"use client";

import { useEffect, type RefObject } from "react";

/** Marks the site footer so the floating back-to-top button can stay above it. */
export const SITE_FOOTER_ATTR = "data-site-footer";
/** CSS custom property (set on the button's wrapper): how many px of the footer are inside the viewport. */
export const FOOTER_LIFT_VAR = "--footer-lift";

/**
 * How many px of the footer are currently inside the viewport (0 while its top edge is still below the fold).
 * The floating button sits at `max(its normal offset, lift + gap)`, so it rides on the footer's top edge
 * instead of covering the footer text, at any viewport width.
 */
export function footerLiftPx(footerTop: number, viewportHeight: number): number {
  if (!Number.isFinite(footerTop) || !Number.isFinite(viewportHeight)) return 0;
  return Math.max(0, Math.round(viewportHeight - footerTop));
}

type StyleTarget = { style: { setProperty(name: string, value: string): void } };
type RectSource = { getBoundingClientRect(): { top: number } };

/** Writes the current lift to the wrapper (no React state: this runs on every scroll frame). */
export function syncFooterLift(wrapper: StyleTarget, footer: RectSource | null, viewportHeight: number): number {
  const lift = footer ? footerLiftPx(footer.getBoundingClientRect().top, viewportHeight) : 0;
  wrapper.style.setProperty(FOOTER_LIFT_VAR, `${lift}px`);
  return lift;
}

/** Keeps `FOOTER_LIFT_VAR` on the wrapper in step with the footer while `enabled` (scroll, resize, layout shifts). */
export function useFooterLift(wrapperRef: RefObject<HTMLElement | null>, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      const wrapper = wrapperRef.current;
      if (!wrapper) return;
      syncFooterLift(wrapper, document.querySelector(`[${SITE_FOOTER_ATTR}]`), window.innerHeight);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    // Late layout changes (comments loading, fonts) move the footer without any scroll event.
    const resizeObserver = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resizeObserver?.observe(document.body);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      resizeObserver?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [wrapperRef, enabled]);
}
