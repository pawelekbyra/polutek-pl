"use client";
// patron zone (docs/architecture/patron-zone.md): the thumbnail of a Premium video (or Premium premiere) for a
// signed-in viewer without Premium. A whole brick wall with a gold padlock, no words: the PREMIUM plate on the tile
// says the rest. Guests keep the sign-in wall (AccessLockOverlay). The video's picture is not drawn at all.
import React, { useId } from "react";
import { useLanguage } from "./LanguageContext";
import { PlayerStateFrame } from "./PlayerStateFrame";

// The whole wall is one drawing, so it scales with the tile. Units are the pixels of the 145x82 desktop tile; one
// brick is centred, behind the padlock.
const WIDTH = 145;
const HEIGHT = 82;
const BRICK = { w: 29, h: 14.25 };
const MIDDLE = { x: (WIDTH - BRICK.w) / 2, y: (HEIGHT - BRICK.h) / 2 };
const MORTAR = "#454545";
const KEYHOLE = "#5a3d00";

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
  // one gradient per tile: a shared id would point into another (possibly hidden) tile
  const gold = `premium-gold-${useId().replace(/:/g, "")}`;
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
        {/* padlock centred on the tile: glossy gold shackle, body, keyhole */}
        <defs>
          <linearGradient id={gold} gradientUnits="userSpaceOnUse" x1="-13" y1="-16" x2="13" y2="17">
            <stop offset="0" stopColor="#ffe9a3" />
            <stop offset="0.45" stopColor="#f5bd1f" />
            <stop offset="1" stopColor="#b97d00" />
          </linearGradient>
        </defs>
        <g data-part="padlock" transform={`translate(${WIDTH / 2} ${HEIGHT / 2})`}>
          <path d="M-8 -2V-8a8 8 0 0 1 16 0V-2" fill="none" stroke={`url(#${gold})`} strokeWidth="4" strokeLinecap="round" />
          <rect x="-13" y="-4" width="26" height="21" rx="6" fill={`url(#${gold})`} />
          <circle cx="0" cy="5" r="3" fill={KEYHOLE} />
          <rect x="-1.2" y="6" width="2.4" height="6" rx="1.2" fill={KEYHOLE} />
        </g>
      </svg>
    </PlayerStateFrame>
  );
}
