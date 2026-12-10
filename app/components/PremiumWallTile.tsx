"use client";
// patron zone (docs/architecture/patron-zone.md): the thumbnail of a Premium video (or Premium premiere) for a
// signed-in viewer without Premium. The Wall's bricks with an ink padlock and no words: the PREMIUM plate on the
// tile says the rest. Guests keep the sign-in wall (AccessLockOverlay). The video's picture is not drawn at all.
import React from "react";
import { cn } from "@/lib/utils";
import { useLanguage } from "./LanguageContext";
import { PlayerStateFrame } from "./PlayerStateFrame";
import styles from "./AccessLockOverlay.module.css";

const SHACKLE = "M29 52 C27 36 28 14 50 11 C72 9 76 28 72 52";
const BODY = "M17 51 C36 47 62 49 85 48 C88 65 86 85 87 103 C64 106 40 104 15 107 C17 88 14 70 17 51 Z";

export function PremiumWallTile() {
  const { tx } = useLanguage();
  return (
    <PlayerStateFrame fill className="rounded-md">
      <div
        className={cn(styles.compact, styles.login)}
        role="img"
        aria-label={tx("Film w Strefie Premium", "Premium Zone video")}
        data-testid="premium-wall"
      >
        <svg className={styles.padlock} viewBox="0 0 100 114" aria-hidden="true" focusable="false">
          {/* a white rim keeps the ink apart from the mortar lines */}
          <path d={SHACKLE} fill="none" stroke="#fff" strokeWidth="22" strokeLinecap="round" />
          <path d={BODY} fill="#fff" stroke="#fff" strokeWidth="12" strokeLinejoin="round" />
          <g fill="#0b0b0b" stroke="#0b0b0b" strokeLinecap="round" strokeLinejoin="round">
            <path d={SHACKLE} fill="none" strokeWidth="11" />
            <path d="M31 47 C29 30 33 17 49 14" fill="none" strokeWidth="4" />
            <path d={BODY} strokeWidth="4" />
            <circle cx="93" cy="42" r="2.6" stroke="none" />
            <circle cx="96" cy="55" r="1.4" stroke="none" />
            <circle cx="7" cy="99" r="2" stroke="none" />
            <path d="M71 104 L71.5 112" fill="none" strokeWidth="3" />
          </g>
          <path d="M51 64 C58 63 62 70 59 76 C58 78 56 79 56 80 L60 93 L43 94 L46 80 C42 77 40 73 42 69 C44 66 47 64 51 64 Z" fill="#fff" />
        </svg>
      </div>
    </PlayerStateFrame>
  );
}
