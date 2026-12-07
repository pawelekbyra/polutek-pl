/**
 * Fits the site address overlay (PlayerWatermark) to the RIGHT GROUP of the control row (owner 2026-12-06: "in one line
 * with the controls"): its letters start at the left ink edge of the sound icon and end at the right ink edge of the
 * last icon (fullscreen), letter to letter with the icons, not with the buttons' padding. The group's width depends
 * on which buttons the player shows (captions, PiP, quality, fullscreen, narrow screens), so it is measured, never
 * hard-coded. Pure arithmetic here (unit tested); the DOM measuring lives in PlayerWatermark.tsx.
 */

/** Smallest readable letter size; below it the text stays at this size, right-aligned (it may then be wider). */
export const WATERMARK_MIN_FONT_PX = 9;
/** Largest letter size (the former width-based size: 1.8 % of the player width, 10-32 px). */
export function watermarkMaxFontPx(playerWidth: number): number {
  return Math.min(32, Math.max(10, playerWidth * 0.018));
}

/** Ink metrics of the text per 1 px of font size (from canvas measureText; letter-spacing included). */
export interface TextInk {
  /** visible letters' width (first glyph's left ink edge to the last glyph's right ink edge) */
  width: number;
  /** gap between the last glyph's right ink edge and the text box's right edge (side bearing + trailing spacing) */
  rightGap: number;
}

/**
 * Text ink per 1 px of font from canvas metrics of `text` WITHOUT letter-spacing, measured at `fontPx`, plus a
 * letter-spacing of `spacingEm` added after every character (as the DOM does, the last one included).
 */
export function textInkPerPx(
  metrics: { width: number; actualBoundingBoxLeft: number; actualBoundingBoxRight: number },
  length: number,
  fontPx: number,
  spacingEm: number,
): TextInk {
  const ls = spacingEm * fontPx;
  const inkRight = metrics.actualBoundingBoxRight + (length - 1) * ls;
  const inkLeft = -metrics.actualBoundingBoxLeft;
  const advance = metrics.width + length * ls;
  return { width: (inkRight - inkLeft) / fontPx, rightGap: (advance - inkRight) / fontPx };
}

/**
 * Large players (owner 2026-12-07): in fullscreen the icon group does not grow, so the group-wide letters fell from
 * 32 px to about 12 px. On a wide player (from this width, or in fullscreen with a mouse) the letters follow the
 * player HEIGHT instead and may stick out to the left of the group; the right edge stays on the fullscreen icon.
 * Windowed players (708 px) and phones (coarse pointer, narrower than this) keep the group-wide size.
 */
export const WATERMARK_WIDE_PLAYER_PX = 1200;
/** Letter size on a wide player: this share of the player height (27 px at 1080 px), at most 32 px. */
export const WATERMARK_WIDE_HEIGHT_SHARE = 0.025;
/** Air between the time chip's top and the letters' baseline when the letters reach over the progress track, px. */
export const WATERMARK_CHIP_CLEARANCE_PX = 6;

export function isWideWatermark(input: { width: number; fullscreen: boolean; finePointer: boolean }): boolean {
  return input.width >= WATERMARK_WIDE_PLAYER_PX || (input.fullscreen && input.finePointer);
}

export function watermarkWideFontPx(playerHeight: number): number {
  return Math.min(32, Math.max(0, playerHeight * WATERMARK_WIDE_HEIGHT_SHARE));
}

export interface WatermarkFit {
  /** font size in px */
  fontSize: number;
  /** distance of the text box's right edge from the right edge of the box it is positioned in, px */
  right: number;
  /** viewport x of the letters' left ink edge (where the address starts) */
  inkLeft: number;
}

/**
 * Font size that makes the letters exactly as wide as the group's ink span, clamped to [min, max]; the text is always
 * right-aligned to the group's right ink edge, so a clamped size keeps that edge and only the left end differs.
 * `floorFont` (wide players, watermarkWideFontPx) raises the size above the group-wide one, never above `maxFont`.
 * `inkLeft`, `inkRight` and `boxRight` are viewport x coordinates (getBoundingClientRect). Null when nothing is laid out.
 */
export function fitWatermark(input: {
  inkLeft: number;
  inkRight: number;
  boxRight: number;
  ink: TextInk;
  minFont: number;
  maxFont: number;
  floorFont?: number;
}): WatermarkFit | null {
  const span = input.inkRight - input.inkLeft;
  if (!(span > 0) || !(input.ink.width > 0)) return null;
  const fitted = Math.min(input.maxFont, Math.max(input.minFont, span / input.ink.width));
  const fontSize = Math.round(Math.max(fitted, Math.min(input.floorFont ?? 0, input.maxFont)) * 100) / 100;
  const right = input.boxRight - input.inkRight - input.ink.rightGap * fontSize;
  const inkLeft = input.inkRight - input.ink.width * fontSize;
  return { fontSize, right: Math.round(right * 100) / 100, inkLeft: Math.round(inkLeft * 100) / 100 };
}

/**
 * Smallest gap between the letters' baseline and the top of the control icons that keeps the address above the time
 * chip riding the playhead, or 0 when the letters do not reach over the progress track (they end right of it).
 * All values are viewport coordinates of the same sliding box (the bar's transform moves them together).
 */
export function chipClearanceGap(input: {
  lettersLeft: number;
  trackRight: number;
  chipTop: number;
  iconTop: number;
  clearance?: number;
}): number {
  if (!(input.lettersLeft < input.trackRight)) return 0;
  const gap = input.iconTop - input.chipTop + (input.clearance ?? WATERMARK_CHIP_CLEARANCE_PX);
  return gap > 0 ? Math.round(gap * 100) / 100 : 0;
}

/**
 * Left ink edge of the group AT REST: the volume slider slides out (width and margins) between the sound button and
 * the next button on hover, which moves the sound icon left (the group is anchored at the right). Adding the slider's
 * current extent back keeps the fitted width still while the viewer hovers the sound button.
 */
export function restInkLeft(soundInkLeft: number, sliderExtent: number): number {
  return soundInkLeft + Math.max(0, sliderExtent);
}
