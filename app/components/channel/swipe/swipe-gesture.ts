import type { SwipeDirection } from "./swipe-playlist";

/** Pure rules of the horizontal page swipe (no DOM state): tested in tests/unit/channel-swipe-gesture.test.ts. */

/** Movement (px) before the axis is decided. */
export const SWIPE_AXIS_SLOP = 10;
/** The move must be this much longer sideways than vertically to count as a horizontal swipe. */
export const SWIPE_AXIS_RATIO = 1.25;
/** A touch starting this close (px) to the left or right screen edge is left to the system "back" gesture. */
export const SWIPE_EDGE_GUARD = 20;
/** Share of the page width that switches the video on release. */
export const SWIPE_COMMIT_RATIO = 0.25;
/** A flick this fast (px per ms) switches the video even over a short distance. */
export const SWIPE_FLICK_VELOCITY = 0.45;
/** Shortest drag (px) a flick may have. */
export const SWIPE_MIN_FLICK_DISTANCE = 24;
export const SWIPE_MIN_MS = 250;
export const SWIPE_MAX_MS = 350;

export type SwipeAxis = "pending" | "x" | "y";

export function lockAxis(dx: number, dy: number): SwipeAxis {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < SWIPE_AXIS_SLOP) return "pending";
  return ax > ay * SWIPE_AXIS_RATIO ? "x" : "y";
}

export function isInsideEdgeGuard(clientX: number, viewportWidth: number): boolean {
  return clientX < SWIPE_EDGE_GUARD || clientX > viewportWidth - SWIPE_EDGE_GUARD;
}

/** Finger moved left (dx < 0) shows the next video; moved right shows the previous one. */
export function directionFromDx(dx: number): SwipeDirection {
  return dx < 0 ? "next" : "prev";
}

export type ReleaseDecision = { commit: false } | { commit: true; direction: SwipeDirection };

/** What to do when the finger lifts: `dx` is the drag (px), `vx` the speed (px/ms, signed), `width` the page width. */
export function decideRelease(dx: number, vx: number, width: number): ReleaseDecision {
  const distance = Math.abs(dx);
  if (distance === 0 || width <= 0) return { commit: false };
  const flick = Math.abs(vx) >= SWIPE_FLICK_VELOCITY && distance >= SWIPE_MIN_FLICK_DISTANCE && Math.sign(vx) === Math.sign(dx);
  if (flick || distance >= width * SWIPE_COMMIT_RATIO) return { commit: true, direction: directionFromDx(dx) };
  return { commit: false };
}

/** Length of the settle animation (ms): the remaining way at the finger's speed, kept within 250-350 ms. */
export function settleDuration(remaining: number, vx: number, width: number): number {
  const speed = Math.abs(vx);
  const natural = speed > 0.1 ? remaining / speed : SWIPE_MIN_MS + (SWIPE_MAX_MS - SWIPE_MIN_MS) * (width > 0 ? Math.min(1, remaining / width) : 0);
  return Math.round(Math.min(SWIPE_MAX_MS, Math.max(SWIPE_MIN_MS, natural)));
}

export type PointSample = { t: number; x: number };

/** Speed over the last `windowMs`; 0 when the finger rested before lifting. */
export function releaseVelocity(samples: readonly PointSample[], now: number, windowMs = 100): number {
  const recent = samples.filter((s) => now - s.t <= windowMs);
  if (recent.length < 2) return 0;
  const first = recent[0]!;
  const last = recent[recent.length - 1]!;
  const dt = last.t - first.t;
  return dt > 0 ? (last.x - first.x) / dt : 0;
}

const BLOCKING_SELECTOR = [
  "input",
  "textarea",
  "select",
  "[contenteditable]:not([contenteditable='false'])",
  "[role='slider']",
  "[role='dialog']",
  "[role='alertdialog']",
  "[role='menu']",
  "[role='listbox']",
  "[aria-modal='true']",
  "[data-radix-popper-content-wrapper]",
  ".mc-scrub",
  "[data-media-slider]",
  "[data-no-swipe]",
].join(",");

/**
 * True when a touch that starts on `target` must never become a page swipe: form fields and the comment editor, sliders
 * (progress bar, volume), menus, dialogs, anything marked `data-no-swipe`, and any element that scrolls sideways itself
 * (carousels, wide tables, code blocks).
 */
export function isSwipeBlockedTarget(target: EventTarget | null, boundary?: Element | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el) {
    if (el.matches(BLOCKING_SELECTOR)) return true;
    if (el instanceof HTMLElement && el.scrollWidth > el.clientWidth + 1) {
      const overflowX = getComputedStyle(el).overflowX;
      if (overflowX === "auto" || overflowX === "scroll") return true;
    }
    if (el === boundary) break;
    el = el.parentElement;
  }
  return false;
}
