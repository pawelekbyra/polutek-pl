import React from "react";
import { cn } from "@/lib/utils";
import type { CommentBadgeKind } from "../types";
import type { Locale } from "@/lib/i18n/routing";
import { useOptionalTx } from "@/lib/i18n/language-context";

/**
 * Small pill under the author's avatar. One shared shape (size, padding, radius, weight, no border or
 * ring) and three colour variants, so the two can never drift apart: "AUTHOR" (the video's creator) is white on near-black, "VIP" (an active
 * paid patron-zone access) near-black on gold: both take the colour of their avatar ring; "BASE" ("Normik", everyone else) is a quiet grey tint. "VIP" is the same word in every language, so only
 * its accessible name is translated.
 */
const TONE: Record<CommentBadgeKind, string> = {
  AUTHOR: "bg-[linear-gradient(135deg,#050505,#2b2f38)] text-white",
  VIP: "bg-[var(--chan-amber-bright)] text-[#14110a]",
  BASE: "bg-[var(--cm-gray-14)] text-[var(--chan-muted-2)]",
};

export function AuthorBadge({ kind, language }: { kind: CommentBadgeKind; language: Locale }) {
  const tx = useOptionalTx(language);
  // Sentence case on purpose: the pill hangs under a 41 px avatar (44 px on desktop) and must stay narrower than the avatar
  // plus the 11 px gap to the text, also for "Créateur" / "Creatore"; capitals would be about 20% wider.
  const className = cn(
    "inline-flex h-[16px] shrink-0 items-center justify-center whitespace-nowrap rounded-[5px] px-[5.5px] text-[9.75px] md:h-[17px] md:px-1.5 md:text-[10.5px] font-bold leading-none",
    TONE[kind],
  );
  if (kind === "VIP") {
    const label = tx("Użytkownik Premium", "Premium user");
    return (
      <span role="img" aria-label={label} title={label} data-badge="vip" className={className}>
        Premium
      </span>
    );
  }
  if (kind === "BASE") {
    return (
      <span data-badge="base" className={className}>
        {tx("Normik", "Base")}
      </span>
    );
  }
  return (
    <span data-badge="author" className={className}>
      {tx("Twórca", "Creator")}
    </span>
  );
}
