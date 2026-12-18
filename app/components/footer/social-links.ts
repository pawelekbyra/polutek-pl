/**
 * Social profiles shown in the footer.
 *
 * `href: null` means "no profile yet": the icon renders as an inert link (click does nothing).
 * To go live, set the full profile URL, e.g. `href: "https://www.instagram.com/<handle>"`:
 * the icon then becomes a normal link opening in a new tab (target="_blank", rel="noopener noreferrer").
 */
export type SocialId = "instagram" | "facebook" | "youtube" | "tiktok" | "x";

export interface SocialLink {
  id: SocialId;
  /** Brand name, used as the accessible name (identical in every language). */
  label: string;
  href: string | null;
}

export const SOCIAL_LINKS: readonly SocialLink[] = [
  { id: "instagram", label: "Instagram", href: null },
  { id: "facebook", label: "Facebook", href: null },
  { id: "youtube", label: "YouTube", href: null },
  { id: "tiktok", label: "TikTok", href: null },
  { id: "x", label: "X", href: null },
];
