"use client";
// patron zone (docs/architecture/patron-zone.md): the thumbnail of a Premium video (or Premium premiere) for a
// signed-in viewer without Premium. A whole brick wall with the owner's yellow hand-drawn padlock (public/premium-padlock.webp), no words: the PREMIUM plate on the tile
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
        {/* the owner's yellow hand-drawn padlock (2026-12-19), 58 units high (about 70% of the tile) and centred a little below the middle; the PREMIUM plate just touches it */}
        <image data-part="padlock" href="/premium-padlock.webp" x={WIDTH / 2 - 22.9} y={16} width="45.8" height="58" preserveAspectRatio="xMidYMid meet" />
      </svg>
    </PlayerStateFrame>
  );
}
