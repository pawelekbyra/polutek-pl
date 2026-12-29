/**
 * The POLUTEK.COM logo (owner's choice 2026-12-18, replaces the sunglasses in the top bar; the glasses stay in the repo, one
 * command back: `npm run logo -- glasses`). The blue POLUTEK lettering and ".COM" in the site blue (--chan-blue, the colour of
 * the Subscribe button), one inline svg, no request. Smaller than the plain wordmark (owner 2026-12-18: "too big"): 16px phones, 18px md+, 14px under
 * 350px (about 165 / 184 / 143 px wide), display:block, no margin or padding, so the top bar stays at --header-h (47px) on phones and desktop.
 * Geometry: polutek-wordmark-com-paths.ts.
 */
import { cn } from "@/lib/utils";
import {
  WORDMARK_COM_BLUE,
  WORDMARK_COM_C,
  WORDMARK_COM_DOT,
  WORDMARK_COM_INK,
  WORDMARK_COM_LETTERS,
  WORDMARK_COM_M,
  WORDMARK_COM_O,
  WORDMARK_COM_STROKE,
  WORDMARK_COM_VIEWBOX,
} from "./polutek-wordmark-com-paths";
import { BADGE_PATH, PLAY_PATH } from "./polutek-wordmark-paths";

/** The play button in front of the lettering (owner 2026-12-28): 146 units wide, 20 units of air after it (owner 2026-12-29: closer). */
const MARK_SPACE = 166;

export default function PolutekWordmarkCom({
  className,
  decorative = false,
}: {
  className?: string;
  /** The parent already supplies the accessible name (for example a labelled link). */
  decorative?: boolean;
}) {
  const [, , textWidth, vbHeight] = WORDMARK_COM_VIEWBOX.split(" ").map(Number);
  const vbWidth = textWidth + MARK_SPACE;
  const blue = `var(--chan-blue, ${WORDMARK_COM_BLUE})`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`${-MARK_SPACE} 0 ${vbWidth} ${vbHeight}`}
      // reserved box (no layout shift): the real size comes from the height class, the ratio from the viewBox
      width={Math.round((vbWidth / vbHeight) * 18)}
      height={18}
      role={decorative ? undefined : "img"}
      aria-label={decorative ? undefined : "POLUTEK.COM"}
      aria-hidden={decorative ? true : undefined}
      focusable="false"
      data-brand-logo="wordmark-com"
      className={cn("m-0 block h-[16px] w-auto shrink-0 select-none overflow-visible p-0 max-[350px]:h-[14px] md:h-[18px]", className)}
    >
      {/* The badge path spans y -10..110: scaled to the letters' height and moved down into the box. */}
      <g transform={`translate(${-MARK_SPACE} 8.67) scale(0.867)`} data-brand-mark="play">
        <path style={{ fill: blue }} d={BADGE_PATH} />
        <path fill="#fff" d={PLAY_PATH} />
      </g>
      <path style={{ fill: `var(--brand-ink, ${WORDMARK_COM_INK})` }} d={WORDMARK_COM_LETTERS} />
      <g style={{ fill: blue }}>
        <circle cx={WORDMARK_COM_DOT.cx} cy={WORDMARK_COM_DOT.cy} r={WORDMARK_COM_DOT.r} />
        <path transform={`translate(${WORDMARK_COM_O.dx} 0)`} fillRule="evenodd" d={WORDMARK_COM_O.d} />
      </g>
      <g style={{ stroke: blue }} fill="none" strokeWidth={WORDMARK_COM_STROKE} strokeLinecap="round" strokeLinejoin="round">
        <path d={WORDMARK_COM_C} />
        <path d={WORDMARK_COM_M} />
      </g>
    </svg>
  );
}
