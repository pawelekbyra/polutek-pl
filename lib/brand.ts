/**
 * Brand strings shown as-is in every language (never translated).
 *
 * PLAYER_WATERMARK_TEXT: the site address drawn as an overlay in the video player, fixed in its top-right corner
 * (app/components/player/PlayerWatermark.tsx). Since 2026-12-06 (owner's decision) this overlay replaces the watermark
 * that used to be burned into every HLS rendition (docs/operations/VIDEO-PIPELINE.md "Znak wodny").
 */
/** The visible address mark (player watermark and footer centre column). Only these two places; legal texts, mails and metadata keep pawelperfect.com. */
export const SITE_MARK_TEXT = "WWW.PAWELPERFECT.COM";
export const PLAYER_WATERMARK_TEXT = SITE_MARK_TEXT;
/** Whether the address overlay is shown in the player (owner 2026-12-18: the address leaves the player; true brings it back). */
export const SHOW_PLAYER_WATERMARK = false;
/** The footer centre column (owner 2026-12-18: WWW.POLUTEK.COM, matching the POLUTEK.COM logo; the player overlay and the legal texts are unchanged). */
export const FOOTER_MARK_TEXT = "WWW.POLUTEK.COM";
