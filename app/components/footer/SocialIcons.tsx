"use client";

import type { ComponentType } from "react";
import { SiFacebook, SiInstagram, SiX, SiYoutube } from "@icons-pack/react-simple-icons";
import { cn } from "@/lib/utils";
import { SOCIAL_LINKS, type SocialId, type SocialLink } from "./social-links";

// Quiet glyphs, close to the 12px footer text line. The 32px hit area comes from the <a>, not the icon. -translate-y-px is a pixel-measured optical offset: the caps of the text sit ~1px above the centre of their line box, a centred icon would look lower.
const ICON_SIZE = 15;

// Simple Icons (MIT). Named imports only, so just these four glyphs reach the bundle.
// color="currentColor" keeps them one muted colour (no brand colours), driven by the link's text colour.
const ICONS: Record<SocialId, ComponentType<{ size?: number; color?: string; className?: string; "aria-hidden"?: boolean }>> = {
  instagram: SiInstagram,
  facebook: SiFacebook,
  youtube: SiYoutube,
  x: SiX,
};

const itemClass =
  "flex h-8 w-8 items-center justify-center rounded-full text-[var(--chan-muted)] transition-colors duration-200 hover:text-[var(--chan-blue)] focus-visible:text-[var(--chan-blue)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--chan-blue)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--chan-nav)]";

interface SocialIconsProps {
  /** Accessible name of the whole group (translated by the caller). */
  groupLabel: string;
  /** Defaults to the footer config; overridable for tests. */
  links?: readonly SocialLink[];
  className?: string;
}

export default function SocialIcons({ groupLabel, links = SOCIAL_LINKS, className }: SocialIconsProps) {
  return (
    <ul role="list" aria-label={groupLabel} className={cn("m-0 flex -translate-y-px list-none items-center gap-0 p-0", className)}>
      {links.map((link) => {
        const Icon = ICONS[link.id];
        return (
          <li key={link.id} className="flex items-center">
            {link.href ? (
              <a href={link.href} target="_blank" rel="noopener noreferrer" aria-label={link.label} className={itemClass}>
                <Icon size={ICON_SIZE} color="currentColor" aria-hidden className="block" />
              </a>
            ) : (
              // No profile URL yet: clickable but inert (no navigation, no scroll to top).
              <a href="#" onClick={(event) => event.preventDefault()} aria-label={link.label} className={itemClass}>
                <Icon size={ICON_SIZE} color="currentColor" aria-hidden className="block" />
              </a>
            )}
          </li>
        );
      })}
    </ul>
  );
}
