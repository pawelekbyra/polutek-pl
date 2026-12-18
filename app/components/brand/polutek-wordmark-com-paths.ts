// The "POLUTEK.COM" logo (owner 2026-12-18): the blue wordmark path (the same letters as polutek-wordmark-blue-paths.ts) followed by
// ".COM" in the site blue, drawn from the same geometry: a round dot, the O of the wordmark (copied), a C and an M made of
// round-capped strokes as thick as the letter stems (24 units of the 100-unit cap height). Hand-written, not generated.
// Spacing (owner 2026-12-18, "too spread out"): measured ink gaps in POLUTEK average 10 units, so K-dot is 11 and dot-C, C-O, O-M are 10.
import { WORDMARK_BLUE_INK, WORDMARK_BLUE_PATH } from "./polutek-wordmark-blue-paths";

export const WORDMARK_COM_VIEWBOX = "0 0 1019.18 104.06";
export const WORDMARK_COM_INK = WORDMARK_BLUE_INK;
export const WORDMARK_COM_BLUE = "#2563eb"; // = --chan-blue (the Subscribe button)
export const WORDMARK_COM_STROKE = 24;
export const WORDMARK_COM_LETTERS = WORDMARK_BLUE_PATH;
/** ".COM": the dot, the O (filled, even-odd), the C and the M (stroked). */
export const WORDMARK_COM_DOT = { cx: 668.53, cy: 89.71, r: 12 };
export const WORDMARK_COM_O = { dx: 708.15, d: "M86.7 51.91a51.91 51.91 0 0 1 103.83 0 51.91 51.91 0 0 1-103.83 0m23.91-.5a27.87 28.88 0 0 0 55.74 0 27.87 28.88 0 0 0-55.74 0" };
export const WORDMARK_COM_C = "M772.60 25.20A39.91 39.91 0 1 0 772.60 78.62";
export const WORDMARK_COM_M = "M921.18 89.71V14.35L964.18 66L1007.18 14.35V89.71";
