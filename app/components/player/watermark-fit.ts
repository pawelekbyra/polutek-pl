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

export interface WatermarkFit {
  /** font size in px */
  fontSize: number;
  /** distance of the text box's right edge from the right edge of the box it is positioned in, px */
  right: number;
}

/**
 * Font size that makes the letters exactly as wide as the group's ink span, clamped to [min, max]; the text is always
 * right-aligned to the group's right ink edge, so a clamped size keeps that edge and only the left end differs.
 * `inkLeft`, `inkRight` and `boxRight` are viewport x coordinates (getBoundingClientRect). Null when nothing is laid out.
 */
export function fitWatermark(input: {
  inkLeft: number;
  inkRight: number;
  boxRight: number;
  ink: TextInk;
  minFont: number;
  maxFont: number;
}): WatermarkFit | null {
  const span = input.inkRight - input.inkLeft;
  if (!(span > 0) || !(input.ink.width > 0)) return null;
  const fontSize = Math.min(input.maxFont, Math.max(input.minFont, span / input.ink.width));
  const right = input.boxRight - input.inkRight - input.ink.rightGap * fontSize;
  return { fontSize: Math.round(fontSize * 100) / 100, right: Math.round(right * 100) / 100 };
}

/**
 * Left ink edge of the group AT REST: the volume slider slides out (width and margins) between the sound button and
 * the next button on hover, which moves the sound icon left (the group is anchored at the right). Adding the slider's
 * current extent back keeps the fitted width still while the viewer hovers the sound button.
 */
export function restInkLeft(soundInkLeft: number, sliderExtent: number): number {
  return soundInkLeft + Math.max(0, sliderExtent);
}
