"use client";

import { useLayoutEffect, useRef } from "react";
import { PLAYER_WATERMARK_TEXT } from "@/lib/brand";
import {
  chipClearanceGap,
  fitWatermark,
  isWideWatermark,
  restInkLeft,
  textInkPerPx,
  watermarkMaxFontPx,
  watermarkWideFontPx,
  WATERMARK_MIN_FONT_PX,
  type TextInk,
} from "./watermark-fit";

/**
 * The site address over the picture, in the bottom-right corner just above the control bar (owner 2026-12-06; replaces
 * the watermark burned into the HLS files). It lives INSIDE the control bar's sliding box (`.mc-bottom` in
 * PolutekControls), so it rides the very same transform, duration and easing as the bar and needs no state or timer of
 * its own: Vidstack's `controlsVisible` (one source of truth, also forced on while paused) toggles `.mc-controls--visible`
 * and the CSS (globals.css, "Player watermark overlay") does the rest. When the bar slides out of the frame the address
 * stops at the frame's bottom edge (a small extra counter-move, same timing) instead of leaving with it, and it rises
 * back above the bar when the controls return.
 *
 * Width (owner 2026-12-06, "in one line with the controls"): the letters span exactly the right group of the control
 * row, from the left ink edge of the sound icon to the right ink edge of the last icon (watermark-fit.ts). The group is
 * measured (ResizeObserver + MutationObserver, one frame later at most), and the result goes into two CSS variables on
 * `.mc-controls` (`--pp-wm-fit-font`, `--pp-wm-fit-right`; the captions read the font one too). Until the first
 * measurement, and where nothing can be measured, the CSS fallback (width-based size, right-aligned) applies. The
 * horizontal position never changes when the controls hide (the bar box only moves vertically).
 *
 * Wide players (owner 2026-12-07: fullscreen letters had shrunk to about 12 px): from 1200 px, or in fullscreen with a
 * mouse, the letters follow the player height (watermarkWideFontPx) and stick out to the left of the group, the right
 * edge still on the fullscreen icon. When they then reach over the progress track, `--pp-wm-fit-clear` lifts them
 * above the time chip riding the playhead (only while the controls are shown; the resting position is unchanged).
 *
 * Decorative only: aria-hidden, no pointer events, not selectable. It is a DOM overlay, so tools that save the HLS
 * segments or record outside the player do not carry it (docs/operations/VIDEO-PIPELINE.md "Znak wodny").
 */
export function PlayerWatermark() {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const mark = ref.current;
    const root = mark?.closest<HTMLElement>(".mc-controls");
    const box = mark?.parentElement;
    if (!mark || !root || !box) return;

    let frame = 0;
    let ink: TextInk | null = null;
    let inkFont = "";

    const measureTextInk = (): TextInk | null => {
      const style = getComputedStyle(mark);
      const font = `${style.fontWeight} 100px ${style.fontFamily}`;
      if (ink && font === inkFont) return ink;
      const ctx = document.createElement("canvas").getContext("2d");
      if (!ctx) return null;
      ctx.font = font;
      const spacingEm = parseFloat(style.letterSpacing) / parseFloat(style.fontSize) || 0;
      ink = textInkPerPx(ctx.measureText(PLAYER_WATERMARK_TEXT), PLAYER_WATERMARK_TEXT.length, 100, spacingEm);
      inkFont = font;
      return ink;
    };

    const apply = () => {
      frame = 0;
      const group = box.querySelector<HTMLElement>(".mc-group");
      const first = group ? visibleChildren(group)[0] : undefined;
      const last = group ? visibleChildren(group).at(-1) : undefined;
      const left = first ? inkEdges(first) : null;
      const right = last ? inkEdges(last) : null;
      if (!left || !right) return clear(root);
      const slider = first?.querySelector<HTMLElement>(".mc-vol-slider");
      const inkLeft = restInkLeft(left.left, slider ? horizontalExtent(slider) : 0);
      const textInk = measureTextInk();
      if (!textInk) return clear(root);
      const player = root.getBoundingClientRect();
      const wide = isWideWatermark({ width: player.width, fullscreen: isFullscreen(root), finePointer: hasFinePointer() });
      const fit = fitWatermark({
        inkLeft,
        inkRight: right.right,
        boxRight: box.getBoundingClientRect().right,
        ink: textInk,
        minFont: WATERMARK_MIN_FONT_PX,
        maxFont: watermarkMaxFontPx(player.width),
        floorFont: wide ? watermarkWideFontPx(player.height) : undefined,
      });
      if (!fit) return clear(root);
      root.style.setProperty("--pp-wm-fit-font", `${fit.fontSize}px`);
      root.style.setProperty("--pp-wm-fit-right", `${fit.right}px`);
      const clearGap = wide ? chipClearance(box, fit.inkLeft) : 0;
      if (clearGap > 0) root.style.setProperty("--pp-wm-fit-clear", `${clearGap}px`);
      else root.style.removeProperty("--pp-wm-fit-clear");
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(apply);
    };

    apply();
    const resize = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    resize?.observe(root);
    const group = box.querySelector(".mc-group");
    if (group) resize?.observe(group);
    // buttons that appear or go (captions, PiP, quality badge text, fullscreen) change the group without resizing the player
    const mutations = typeof MutationObserver === "undefined" ? null : new MutationObserver(schedule);
    if (group) mutations?.observe(group, { childList: true, subtree: true, characterData: true });
    const fonts = typeof document !== "undefined" ? document.fonts : undefined;
    const onFonts = () => {
      ink = null;
      schedule();
    };
    fonts?.addEventListener?.("loadingdone", onFonts);
    void fonts?.ready?.then(onFonts);
    document.addEventListener("fullscreenchange", schedule);

    return () => {
      if (frame) cancelAnimationFrame(frame);
      resize?.disconnect();
      mutations?.disconnect();
      fonts?.removeEventListener?.("loadingdone", onFonts);
      document.removeEventListener("fullscreenchange", schedule);
      clear(root);
    };
  }, []);

  return (
    <div ref={ref} className="pp-wm" aria-hidden="true" data-testid="player-watermark" draggable={false}>
      {PLAYER_WATERMARK_TEXT}
    </div>
  );
}

function clear(root: HTMLElement) {
  root.style.removeProperty("--pp-wm-fit-font");
  root.style.removeProperty("--pp-wm-fit-right");
  root.style.removeProperty("--pp-wm-fit-clear");
}

function isFullscreen(root: HTMLElement): boolean {
  const doc = document as Document & { webkitFullscreenElement?: Element | null };
  const el = doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null;
  return Boolean(el && (el === root || el.contains(root)));
}

function hasFinePointer(): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia("(pointer: fine)").matches;
}

/**
 * Baseline gap above the icons that keeps the letters clear of the playhead time chip (0 when the letters end right
 * of the progress track). The icon top is the row's centre minus half a 20px icon, as in the CSS (--pp-wm-icon-top).
 */
function chipClearance(box: HTMLElement, lettersLeft: number): number {
  const track = box.querySelector<HTMLElement>(".mc-track-area");
  const chip = box.querySelector<HTMLElement>(".mc-chip--playhead");
  const bar = box.querySelector<HTMLElement>(".mc-bar");
  if (!track || !chip || !bar) return 0;
  const chipRect = chip.getBoundingClientRect();
  if (chipRect.height === 0) return 0;
  const barRect = bar.getBoundingClientRect();
  return chipClearanceGap({
    lettersLeft,
    trackRight: track.getBoundingClientRect().right,
    chipTop: chipRect.top,
    iconTop: barRect.top + barRect.height / 2 - 10,
  });
}

function visibleChildren(group: HTMLElement): HTMLElement[] {
  return Array.from(group.children).filter((el): el is HTMLElement => {
    if (!(el instanceof HTMLElement)) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && getComputedStyle(el).display !== "none";
  });
}

/** Width plus horizontal margins (the volume slider's slide-out). */
function horizontalExtent(el: HTMLElement): number {
  const style = getComputedStyle(el);
  if (style.display === "none") return 0;
  return el.getBoundingClientRect().width + (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0);
}

const SHAPES = "path, line, polyline, polygon, rect, circle, ellipse";

/**
 * Visible left and right edges of a control: the drawn lines of its icon (shape boxes plus half the pen width) or,
 * for the quality badge, its outlined box. Not the button's hit area.
 */
function inkEdges(control: HTMLElement): { left: number; right: number } | null {
  const badge = control.querySelector<HTMLElement>(".mc-quality-badge");
  if (badge) {
    const r = badge.getBoundingClientRect();
    return r.width > 0 ? { left: r.left, right: r.right } : null;
  }
  const svg = control.querySelector<SVGSVGElement>("svg");
  if (!svg) return null;
  const svgRect = svg.getBoundingClientRect();
  const viewBox = svg.viewBox?.baseVal;
  const scale = viewBox && viewBox.width > 0 ? svgRect.width / viewBox.width : 1;
  let left = Infinity;
  let right = -Infinity;
  for (const shape of Array.from(svg.querySelectorAll<SVGGraphicsElement>(SHAPES))) {
    const r = shape.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    const style = getComputedStyle(shape);
    const pen = style.stroke && style.stroke !== "none" ? ((parseFloat(style.strokeWidth) || 0) * scale) / 2 : 0;
    left = Math.min(left, r.left - pen);
    right = Math.max(right, r.right + pen);
  }
  return Number.isFinite(left) && right > left ? { left, right } : null;
}
