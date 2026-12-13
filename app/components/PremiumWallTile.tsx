"use client";
// patron zone (docs/architecture/patron-zone.md): the thumbnail of a Premium video (or Premium premiere) for a
// signed-in viewer without Premium. A whole brick wall with a gold padlock, no words: the PREMIUM plate on the tile
// says the rest. Guests keep the sign-in wall (AccessLockOverlay). The video's picture is not drawn at all.
import React from "react";
import { useLanguage } from "./LanguageContext";
import { PlayerStateFrame } from "./PlayerStateFrame";

// The whole wall is one drawing, so it scales with the tile. Units are the pixels of the 145x82 desktop tile; one
// brick is centred, behind the padlock.
const WIDTH = 145;
const HEIGHT = 82;
const BRICK = { w: 29, h: 14.25 };
const MIDDLE = { x: (WIDTH - BRICK.w) / 2, y: (HEIGHT - BRICK.h) / 2 };
const MORTAR = "#454545";
const GOLD = "#f2b81f";
const GOLD_EDGE = "#8a6400";

/** Horizontal joints, then the vertical joints of every row (every other row is shifted by half a brick). */
function mortarPath(): string {
  const parts: string[] = [];
  for (let row = -3; row <= 3; row++) {
    const y = MIDDLE.y + row * BRICK.h;
    parts.push(`M0 ${y}H${WIDTH}`, `M0 ${y + BRICK.h}H${WIDTH}`);
    const shift = row % 2 === 0 ? 0 : BRICK.w / 2;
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
        {/* padlock centred on the tile: shackle, body, keyhole */}
        <g data-part="padlock" transform={`translate(${WIDTH / 2} ${HEIGHT / 2})`}>
          <path d="M-7 -3V-9a7 7 0 0 1 14 0V-3" fill="none" stroke={GOLD_EDGE} strokeWidth="5.5" />
          <path d="M-7 -3V-9a7 7 0 0 1 14 0V-3" fill="none" stroke={GOLD} strokeWidth="3.5" />
          <rect x="-12" y="-4" width="24" height="20" rx="3.5" fill={GOLD} stroke={GOLD_EDGE} strokeWidth="1" />
          <circle cx="0" cy="4" r="2.6" fill={GOLD_EDGE} />
          <path d="M-1.2 5h2.4l.7 5.5h-3.8z" fill={GOLD_EDGE} />
        </g>
      </svg>
    </PlayerStateFrame>
  );
}
