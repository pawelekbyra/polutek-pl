import { PLAYER_WATERMARK_TEXT, SHOW_PLAYER_WATERMARK } from "@/lib/brand";

/**
 * The site address over the picture (owner 2026-12-06; replaces the watermark burned into the HLS files), fixed in the
 * player's TOP-RIGHT corner (owner 2026-12-08). It never moves: it is a direct child of `.mc-controls`, outside the
 * sliding control bar, with no transition, so showing or hiding the controls leaves it exactly where it is.
 *
 * Size and position are plain CSS (globals.css, "Player watermark overlay"), in cq units of `.mc-controls` (a size
 * container covering the player): the letters follow the player HEIGHT, the gap to the top and right edges is a share
 * of the player's shorter side, plus the safe-area insets in fullscreen. Nothing is measured in script.
 *
 * SHOW_PLAYER_WATERMARK in lib/brand.ts switches it off (it was off for a few hours on 2026-12-18); the text is WWW.POLUTEK.COM.
 *
 * Decorative only: aria-hidden, no pointer events, not selectable. It is a DOM overlay, so tools that save the HLS
 * segments or record outside the player do not carry it (docs/operations/VIDEO-PIPELINE.md "Znak wodny").
 */
export function PlayerWatermark() {
  if (!SHOW_PLAYER_WATERMARK) return null;
  return (
    <div className="pp-wm" aria-hidden="true" data-testid="player-watermark" draggable={false}>
      {PLAYER_WATERMARK_TEXT}
    </div>
  );
}
