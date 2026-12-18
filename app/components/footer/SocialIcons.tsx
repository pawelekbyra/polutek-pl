"use client";

import type { ComponentType, CSSProperties } from "react";
import { SiFacebook, SiInstagram, SiTiktok, SiX, SiYoutube } from "@icons-pack/react-simple-icons";
import { cn } from "@/lib/utils";
import { SOCIAL_LINKS, type SocialId, type SocialLink } from "./social-links";

// 18px icons next to the unchanged 12px footer text (owner 2026-12-18: bigger and a tighter 32px-wide tap area, 14px between the glyphs; before that
// 13px, owner 2026-12-10, mockup "A": visible heights Facebook 13, Instagram and X 12.2, YouTube 11).
// They are optically centred on the middle of the domain's capital letters (equal overhang above and below).
// The simple-icons glyphs have different shapes and heights inside their 24x24 viewBox (measured with getBBox), so each
// icon gets its own size: the round Facebook mark shows the full 13px, the square Instagram and the X a bit less,
// the wide YouTube less still, so that all four LOOK equally big.
// Vertical placement: the list is baseline-aligned (items-baseline here, md:items-baseline in the footer row) and a
// block svg has its bottom edge on the baseline; iconShift moves it down to the centre line. Sizes and offsets are
// verified by pixel measurement. The hit area is the <a> padding, not the glyph.
export const ICON_HEIGHT = 18;
export const TEXT_CAP_HEIGHT = 9;
export const OPTICAL_SCALE: Record<SocialId, number> = { instagram: 12.2 / 13, facebook: 1, youtube: 11 / 13, tiktok: 12.2 / 13, x: 12.2 / 13 };
export const GLYPH_HEIGHT: Record<SocialId, number> = { instagram: 24, facebook: 23.912, youtube: 16.91, tiktok: 24, x: 24 };
/** Empty space below the glyph inside the 24x24 viewBox (YouTube is centred, so it has 3.5 units below its ink). */
export const GLYPH_BOTTOM_GAP: Record<SocialId, number> = { instagram: 0, facebook: 0.044, youtube: 3.545, tiktok: 0, x: 0 };
/** Quarter-pixel nudge from the pixel measurement at 1x / 1.25x / 1.5x (rasterisation puts the glyphs a bit high). */
const RASTER_NUDGE = 0.25;
/** Visible (ink) height of an icon in px. */
export const iconInkHeight = (id: SocialId): number => ICON_HEIGHT * OPTICAL_SCALE[id];
export const iconSize = (id: SocialId): number => +((iconInkHeight(id) * 24) / GLYPH_HEIGHT[id]).toFixed(2);
/** Down from the baseline: the viewBox space under the glyph, plus half of what the icon is taller than the capitals. */
export const iconShift = (id: SocialId): number =>
  +((iconSize(id) * GLYPH_BOTTOM_GAP[id]) / 24 + (iconInkHeight(id) - TEXT_CAP_HEIGHT) / 2 + RASTER_NUDGE).toFixed(2);

// Simple Icons (MIT). Named imports only, so just these four glyphs reach the bundle.
// color="currentColor" keeps them one muted colour (no brand colours), driven by the link's text colour.
const ICONS: Record<SocialId, ComponentType<{ size?: number; color?: string; className?: string; style?: CSSProperties; "aria-hidden"?: boolean }>> = {
  instagram: SiInstagram,
  facebook: SiFacebook,
  youtube: SiYoutube,
  tiktok: SiTiktok,
  x: SiX,
};

const itemClass =
  "flex items-end justify-center rounded-full px-[7px] py-[11px] max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-top-2 max-md:after:-bottom-1 text-[var(--chan-muted)] transition-colors duration-200 hover:text-[var(--chan-blue)] focus-visible:text-[var(--chan-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chan-blue)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--chan-nav)]";

interface SocialIconsProps {
  /** Accessible name of the whole group (translated by the caller). */
  groupLabel: string;
  /** Defaults to the footer config; overridable for tests. */
  links?: readonly SocialLink[];
  className?: string;
}

export default function SocialIcons({ groupLabel, links = SOCIAL_LINKS, className }: SocialIconsProps) {
  return (
    <ul role="list" aria-label={groupLabel} className={cn("m-0 flex list-none items-baseline gap-0 p-0", className)}>
      {links.map((link) => {
        const Icon = ICONS[link.id];
        return (
          <li key={link.id} className="flex items-baseline">
            {link.href ? (
              <a href={link.href} target="_blank" rel="noopener noreferrer" aria-label={link.label} className={itemClass}>
                <Icon size={iconSize(link.id)} color="currentColor" aria-hidden className="relative block" style={{ top: iconShift(link.id) }} />
              </a>
            ) : (
              // No profile URL yet: clickable but inert (no navigation, no scroll to top).
              <a href="#" onClick={(event) => event.preventDefault()} aria-label={link.label} className={itemClass}>
                <Icon size={iconSize(link.id)} color="currentColor" aria-hidden className="relative block" style={{ top: iconShift(link.id) }} />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
