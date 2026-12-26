import React from "react";
import { cn } from "@/lib/utils";
import type { CommentBadgeKind } from "../types";
import type { Locale } from "@/lib/i18n/routing";
import { useOptionalTx } from "@/lib/i18n/language-context";

/**
 * Small pill under the author's avatar. One shared shape (size, padding, radius, weight, no border or
 * ring) and three colour variants, so the two can never drift apart: "AUTHOR" (the video's creator) is white on near-black, "VIP" (an active
 * paid patron-zone access) near-black on gold: both take the colour of their avatar ring; "BASE" ("Normik", everyone else) is a quiet grey tint. "VIP" is the same word in every language, so only
 * its accessible name is translated. `size="sm"` is for replies, whose avatar is 24 px: the pill stays narrow enough not to
 * touch the text.
 */
const TONE: Record<CommentBadgeKind, string> = {
  AUTHOR: "bg-[linear-gradient(135deg,#050505,#2b2f38)] text-white",
  VIP: "bg-[var(--chan-amber-bright)] text-[#14110a]",
  BASE: "bg-[var(--cm-gray-14)] text-[var(--chan-muted-2)]",
};

export function AuthorBadge({ kind, language, size = "md" }: { kind: CommentBadgeKind; language: Locale; size?: "md" | "sm" }) {
  const tx = useOptionalTx(language);
  // Sentence case on purpose: the pill hangs under a 40 px (replies: 24 px) avatar and must stay narrower than the avatar
  // plus the 12 px gap to the text, also for "Créateur" / "Creatore"; capitals would be about 20% wider.
  const className = cn(
    "inline-flex shrink-0 items-center justify-center whitespace-nowrap font-bold leading-none",
    size === "sm" ? "h-[15px] rounded-[4px] px-[3px] text-[9px]" : "h-[17px] rounded-[5px] px-1.5 text-[10.5px]",
    TONE[kind],
  );
  if (kind === "VIP") {
    const label = tx("Użytkownik VIP", "VIP user");
    return (
      <span role="img" aria-label={label} title={label} data-badge="vip" className={className}>
        VIP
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
