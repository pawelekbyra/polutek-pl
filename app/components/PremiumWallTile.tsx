"use client";
// patron zone (docs/architecture/patron-zone.md): the thumbnail of a Premium video (or Premium premiere) for a
// signed-in viewer without Premium. A whole brick wall with a gold padlock (dark outline), no words: the PREMIUM plate on the tile
// says the rest. Guests keep the sign-in wall (AccessLockOverlay). The video's picture is not drawn at all.
import React from "react";
import { useLanguage } from "./LanguageContext";
import { PlayerStateFrame } from "./PlayerStateFrame";

// The whole wall is one drawing, so it scales with the tile. Units are the pixels of the 145x82 desktop tile. The rows
// sit 8 units below the middle, so that no joint runs along the bottom edge of the PREMIUM plate (it looked like a
// thicker outline); the row behind the shackle has no upright joint in the middle.
const WIDTH = 145;
const HEIGHT = 82;
const BRICK = { w: 29, h: 14.25 };
const MIDDLE = { x: (WIDTH - BRICK.w) / 2, y: (HEIGHT - BRICK.h) / 2 + 8 };
const MORTAR = "#454545";
const GOLD = "#fbbf24";
const OUTLINE = "#17161b";
const SHACKLE = "M-7.5 -2V-10a7.5 7.5 0 0 1 15 0V-2";

/** Horizontal joints, then the vertical joints of every row (every other row is shifted by half a brick). */
function mortarPath(): string {
  const parts: string[] = [];
  for (let row = -3; row <= 3; row++) {
    const y = MIDDLE.y + row * BRICK.h;
    parts.push(`M0 ${y}H${WIDTH}`, `M0 ${y + BRICK.h}H${WIDTH}`);
    const shift = row % 2 === 0 ? BRICK.w / 2 : 0;
    for (let col = -3; col <= 4; col++) {
      const x = MIDDLE.x + shift + col * BRICK.w;
      if (x > 0 && x < WIDTH) parts.push(`M${x} ${y}v${BRICK.h}`);
    }
  }
  return parts.join("");
}
const MORTAR_PATH = mortarPath();

export function PremiumWallTile() {
  const { tx } = useLanguage();
  return (
    <PlayerStateFrame fill className="rounded-md">
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        preserveAspectRatio="xMidYMid slice"
        role="img"
        aria-label={tx("Film w Strefie Premium", "Premium Zone video")}
        data-testid="premium-wall"
      >
        <rect width={WIDTH} height={HEIGHT} fill="#fff" />
        <path d={MORTAR_PATH} fill="none" stroke={MORTAR} strokeWidth="1.5" />
        {/* padlock in the colour of the PREMIUM plate with a dark outline, small and a little below the middle to clear the plate */}
        <g data-part="padlock" transform={`translate(${WIDTH / 2} ${HEIGHT / 2 + 3}) scale(0.85)`}>
          <path d={SHACKLE} fill="none" stroke={OUTLINE} strokeWidth="5.2" />
          <path d={SHACKLE} fill="none" stroke={GOLD} strokeWidth="2.8" />
          <rect x="-13" y="-4" width="26" height="22" rx="5" fill={GOLD} stroke={OUTLINE} strokeWidth="1.3" />
          <path d="M0 2.2a3 3 0 0 1 1.5 5.6l.9 5h-4.8l.9-5A3 3 0 0 1 0 2.2z" fill={OUTLINE} />
        </g>
      </svg>
    </PlayerStateFrame>
  );
}
