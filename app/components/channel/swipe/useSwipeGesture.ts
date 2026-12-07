"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  decideRelease,
  isInsideEdgeGuard,
  isSwipeBlockedTarget,
  lockAxis,
  releaseVelocity,
  settleDuration,
  type PointSample,
  type SwipeAxis,
} from "./swipe-gesture";
import type { SwipeDirection } from "./swipe-playlist";

export type SwipePhase = "idle" | "dragging" | "settling";

type Gesture = {
  active: boolean;
  id: number;
  x0: number;
  y0: number;
  dx: number;
  axis: SwipeAxis;
  width: number;
  reduced: boolean;
  samples: PointSample[];
  timer: number;
  /** A switch was requested and the page has not changed yet. */
  committed: boolean;
};

/** The top bar (Navbar) is part of the wagon: it takes the same transform as the page, and the ghost carries its own copy. */
const TOPBAR_SELECTOR = "header.polutek-watch-nav";

/** The elements that move together with the track: the page's track and the sticky top bar. */
type Chrome = { header: HTMLElement | null; shell: HTMLElement | null };

const EASING = "cubic-bezier(0.22, 0.8, 0.3, 1)";
/** How long the new page may take to replace the old one after the slide-out before the old one slides back. */
const COMMIT_GUARD_MS = 900;
const LANDSCAPE_PHONE = "(orientation: landscape) and (max-height: 520px)";

type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null };

function gestureDisabledNow(): boolean {
  const doc = document as FullscreenDocument;
  if (doc.fullscreenElement || doc.webkitFullscreenElement) return true;
  if (window.matchMedia?.(LANDSCAPE_PHONE).matches) return true;
  const modals = document.querySelectorAll("dialog[open], [aria-modal='true']");
  if (Array.from(modals).some((el) => el.getClientRects().length > 0) || document.body.hasAttribute("data-scroll-locked")) return true;
  return window.getSelection()?.type === "Range";
}

/**
 * Horizontal page drag for the watch page (touch only). The viewport is the clipping element, the track holds the
 * page and moves with `translate3d` while the finger drags; the transform exists only during a gesture, so at rest
 * the page has no containing block for fixed children. The hook never decides which video comes next: it reports
 * `onCommit(direction)` and waits for `pageKey` (the open video) to change.
 */
export function useSwipeGesture({
  enabled,
  pageKey,
  onCommit,
  onCommitStart,
}: {
  enabled: boolean;
  pageKey: string | undefined;
  onCommit: (direction: SwipeDirection) => void;
  /** The release decided to switch; the slide-out starts now (warm the target while it runs). */
  onCommitStart?: (direction: SwipeDirection) => void;
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<SwipePhase>("idle");
  const [ghostTop, setGhostTop] = useState(0);
  const onCommitRef = useRef(onCommit);
  const onCommitStartRef = useRef(onCommitStart);
  const chrome = useRef<Chrome>({ header: null, shell: null });
  const g = useRef<Gesture>({ active: false, id: -1, x0: 0, y0: 0, dx: 0, axis: "pending", width: 0, reduced: false, samples: [], timer: 0, committed: false });

  useEffect(() => {
    onCommitRef.current = onCommit;
    onCommitStartRef.current = onCommitStart;
  });

  const reset = useCallback(() => {
    const track = trackRef.current;
    const viewport = viewportRef.current;
    window.clearTimeout(g.current.timer);
    if (track) {
      track.style.transition = "";
      track.style.transform = "";
      track.style.willChange = "";
    }
    const { header, shell } = chrome.current;
    if (header) {
      header.style.transition = "";
      header.style.transform = "";
      header.style.willChange = "";
    }
    if (shell) shell.style.overflowX = "";
    chrome.current = { header: null, shell: null };
    if (viewport) viewport.style.userSelect = "";
    g.current.active = false;
    g.current.axis = "pending";
    g.current.dx = 0;
    g.current.committed = false;
    setPhase("idle");
  }, []);

  /** Switch by keyboard or script: no slide, the same commit path (scroll to top, focus and announcement follow it). */
  const commitNow = useCallback((direction: SwipeDirection) => {
    const state = g.current;
    state.committed = true;
    window.clearTimeout(state.timer);
    // If the switch is refused (the page never changes) the next gesture must not stay blocked.
    state.timer = window.setTimeout(() => {
      state.committed = false;
    }, COMMIT_GUARD_MS);
    onCommitRef.current(direction);
  }, []);

  // The open video changed (swipe, sidebar, Back): the new page replaces the old one at rest, scrolled to its top.
  const lastKey = useRef(pageKey);
  useLayoutEffect(() => {
    if (lastKey.current === pageKey) return;
    lastKey.current = pageKey;
    if (g.current.committed) window.scrollTo(0, 0);
    reset();
  }, [pageKey, reset]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const track = trackRef.current;
    if (!enabled || !viewport || !track) return;
    const state = g.current;
    const reduceQuery = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    let swallowClickUntil = 0;

    const setX = (x: number) => {
      const transform = `translate3d(${x}px, 0, 0)`;
      track.style.transform = transform;
      const header = chrome.current.header;
      if (header) header.style.transform = transform;
    };

    const settle = (target: number, duration: number, done: () => void) => {
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        track.removeEventListener("transitionend", onEnd);
        window.clearTimeout(state.timer);
        done();
      };
      const onEnd = (event: TransitionEvent) => {
        if (event.target === track && event.propertyName === "transform") finish();
      };
      track.addEventListener("transitionend", onEnd);
      window.clearTimeout(state.timer);
      state.timer = window.setTimeout(finish, duration + 80);
      track.style.transition = `transform ${duration}ms ${EASING}`;
      const header = chrome.current.header;
      if (header) header.style.transition = track.style.transition;
      void track.offsetWidth; // start the transition from the transform the drag left
      setX(target);
    };

    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch") return;
      if (!event.isPrimary) {
        // A second finger (pinch): give the drag back.
        if (state.active && state.axis === "x") settle(0, 200, reset);
        state.active = false;
        return;
      }
      if (state.active || state.committed || track.style.transition) return;
      if (isInsideEdgeGuard(event.clientX, window.innerWidth) || gestureDisabledNow() || isSwipeBlockedTarget(event.target, viewport)) return;
      Object.assign(state, {
        active: true,
        id: event.pointerId,
        x0: event.clientX,
        y0: event.clientY,
        dx: 0,
        axis: "pending" as SwipeAxis,
        width: track.offsetWidth,
        samples: [{ t: event.timeStamp, x: event.clientX }],
      });
    };

    const begin = () => {
      state.reduced = Boolean(reduceQuery?.matches);
      if (state.reduced) return; // reduced motion: no drag preview and no slide; the release still switches
      // The ghost starts where the top bar is (at the viewport top when it is stuck, above the page when the page is at its
      // top): its own copy of the bar then sits exactly over the real one. The sticky bar is not inside the track, so it is
      // moved with the same transform (a transform on a sticky element keeps it sticky); the page shell clips what leaves.
      const header = document.querySelector<HTMLElement>(TOPBAR_SELECTOR);
      const top = track.getBoundingClientRect().top;
      setGhostTop(header ? Math.round(header.getBoundingClientRect().top - top) : 0);
      const shell = header?.parentElement ?? null;
      chrome.current = { header, shell };
      if (header) header.style.willChange = "transform";
      if (shell) shell.style.overflowX = "clip";
      track.style.willChange = "transform";
      viewport.style.userSelect = "none";
      setPhase("dragging");
    };

    const onMove = (event: PointerEvent) => {
      if (!state.active || event.pointerId !== state.id) return;
      const dx = event.clientX - state.x0;
      const dy = event.clientY - state.y0;
      if (state.axis === "pending") {
        const axis = lockAxis(dx, dy);
        if (axis === "pending") return;
        if (axis === "y") {
          state.active = false; // the page scrolls (the browser takes the touch)
          return;
        }
        state.axis = "x";
        begin();
      }
      state.dx = dx;
      state.samples.push({ t: event.timeStamp, x: event.clientX });
      if (state.samples.length > 12) state.samples.shift();
      if (!state.reduced) setX(Math.max(-state.width, Math.min(state.width, dx)));
    };

    const onUp = (event: PointerEvent) => {
      if (!state.active || event.pointerId !== state.id) return;
      state.active = false;
      if (state.axis !== "x") return;
      swallowClickUntil = performance.now() + 350;
      const vx = releaseVelocity(state.samples, event.timeStamp);
      const decision = decideRelease(state.dx, vx, state.width);
      if (state.reduced) {
        if (decision.commit) commitNow(decision.direction);
        return;
      }
      const shown = Math.max(-state.width, Math.min(state.width, state.dx));
      setPhase("settling");
      if (!decision.commit) {
        settle(0, settleDuration(Math.abs(shown), vx, state.width), reset);
        return;
      }
      const target = (decision.direction === "next" ? -1 : 1) * state.width;
      onCommitStartRef.current?.(decision.direction);
      settle(target, settleDuration(state.width - Math.abs(shown), vx, state.width), () => {
        state.committed = true;
        onCommitRef.current(decision.direction);
        // The page did not change (the switch was refused): slide the old page back.
        state.timer = window.setTimeout(() => {
          state.committed = false;
          track.style.transition = "";
          settle(0, 250, reset);
        }, COMMIT_GUARD_MS);
      });
    };

    const onCancel = (event: PointerEvent) => {
      if (!state.active || event.pointerId !== state.id) return;
      state.active = false;
      if (state.axis === "x" && !state.reduced) {
        setPhase("settling");
        settle(0, 250, reset);
      }
    };

    const onResize = () => {
      if (state.active || state.committed || track.style.transition) {
        state.active = false;
        reset();
      }
    };

    // A drag that ended on a link or button must not also click it.
    const onClick = (event: MouseEvent) => {
      if (performance.now() < swallowClickUntil) {
        event.preventDefault();
        event.stopPropagation();
      }
    };

    viewport.addEventListener("pointerdown", onDown, { passive: true });
    viewport.addEventListener("pointermove", onMove, { passive: true });
    viewport.addEventListener("pointerup", onUp, { passive: true });
    viewport.addEventListener("pointercancel", onCancel, { passive: true });
    viewport.addEventListener("click", onClick, true);
    window.addEventListener("resize", onResize);
    window.addEventListener("orientationchange", onResize);
    return () => {
      viewport.removeEventListener("pointerdown", onDown);
      viewport.removeEventListener("pointermove", onMove);
      viewport.removeEventListener("pointerup", onUp);
      viewport.removeEventListener("pointercancel", onCancel);
      viewport.removeEventListener("click", onClick, true);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("orientationchange", onResize);
      if (state.active || state.committed || track.style.transition) {
        state.active = false;
        reset();
      }
    };
  }, [enabled, commitNow, reset]);

  return { viewportRef, trackRef, phase, ghostTop, commitNow };
}
