"use client";

import type { ComponentType, CSSProperties } from "react";
import { SiFacebook, SiInstagram, SiX, SiYoutube } from "@icons-pack/react-simple-icons";
import { cn } from "@/lib/utils";
import { SOCIAL_LINKS, type SocialId, type SocialLink } from "./social-links";

// The icons are exactly as tall as the capital letters of the footer text (owner 2026-12-10): the ink of every glyph
// spans cap top to baseline of the 12px domain text (9px ink). The simple-icons glyphs have different heights inside
// their 24x24 viewBox (measured with getBBox), so each icon gets its own size to show the same visible height.
// Vertical placement: the list is baseline-aligned (items-baseline here, md:items-baseline in the footer row) and a
// block svg has its bottom edge on the baseline, so the glyph bottom sits on the text baseline, its top on the cap line.
// The hit area is the <a> padding, not the glyph.
export const ICON_CAP_HEIGHT = 9;
export const GLYPH_HEIGHT: Record<SocialId, number> = { instagram: 24, facebook: 23.912, youtube: 16.91, x: 24 };
/** Empty space below the glyph inside the 24x24 viewBox (YouTube is centred, so it has 3.5 units below its ink). */
export const GLYPH_BOTTOM_GAP: Record<SocialId, number> = { instagram: 0, facebook: 0.044, youtube: 3.545, x: 0 };
export const iconSize = (id: SocialId): number => +((ICON_CAP_HEIGHT * 24) / GLYPH_HEIGHT[id]).toFixed(2);
/** Push the svg down by that empty space so the INK (not the viewBox) rests on the baseline. */
export const iconShift = (id: SocialId): number => +((iconSize(id) * GLYPH_BOTTOM_GAP[id]) / 24).toFixed(2);

// Simple Icons (MIT). Named imports only, so just these four glyphs reach the bundle.
// color="currentColor" keeps them one muted colour (no brand colours), driven by the link's text colour.
const ICONS: Record<SocialId, ComponentType<{ size?: number; color?: string; className?: string; style?: CSSProperties; "aria-hidden"?: boolean }>> = {
  instagram: SiInstagram,
  facebook: SiFacebook,
  youtube: SiYoutube,
  x: SiX,
};

const itemClass =
  "flex items-end justify-center rounded-full px-[7.5px] py-[11.5px] max-md:relative max-md:after:absolute max-md:after:inset-x-0 max-md:after:-top-2 max-md:after:-bottom-1 text-[var(--chan-muted)] transition-colors duration-200 hover:text-[var(--chan-blue)] focus-visible:text-[var(--chan-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chan-blue)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--chan-nav)]";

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
