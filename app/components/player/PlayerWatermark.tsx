import { PLAYER_WATERMARK_TEXT } from "@/lib/brand";

/**
 * The site address over the picture, in the bottom-right corner just above the control bar (owner 2026-12-06; replaces
 * the watermark burned into the HLS files). It lives INSIDE the control bar's sliding box (`.mc-bottom` in
 * PolutekControls), so it rides the very same transform, duration and easing as the bar and needs no state or timer of
 * its own: Vidstack's `controlsVisible` (one source of truth, also forced on while paused) toggles `.mc-controls--visible`
 * and the CSS (globals.css, "Player watermark overlay") does the rest. When the bar slides out of the frame the address
 * stops at the frame's bottom edge (a small extra counter-move, same timing) instead of leaving with it, and it rises
 * back above the bar when the controls return.
 *
 * Decorative only: aria-hidden, no pointer events, not selectable. It is a DOM overlay, so tools that save the HLS
 * segments or record outside the player do not carry it (docs/operations/VIDEO-PIPELINE.md "Znak wodny").
 */
export function PlayerWatermark() {
  return (
    <div className="pp-wm" aria-hidden="true" data-testid="player-watermark" draggable={false}>
      {PLAYER_WATERMARK_TEXT}
    </div>
  );
}
