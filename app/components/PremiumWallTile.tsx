"use client";
// patron zone (docs/architecture/patron-zone.md): the thumbnail of a Premium video (or Premium premiere) for a
// signed-in viewer without Premium. A brick wall with the middle brick knocked out and someone peeking through, no
// words: the PREMIUM plate on the tile says the rest. Guests keep the sign-in wall (AccessLockOverlay). The video's
// picture is not drawn at all.
import React from "react";
import { useLanguage } from "./LanguageContext";
import { PlayerStateFrame } from "./PlayerStateFrame";

// The whole wall is one drawing, so the hole always sits exactly on a brick whatever the tile size. Units are the
// pixels of the 145x82 desktop tile; the middle brick is centred.
const WIDTH = 145;
const HEIGHT = 82;
const BRICK = { w: 29, h: 14.25 };
export const PREMIUM_WALL_HOLE = { x: (WIDTH - BRICK.w) / 2, y: (HEIGHT - BRICK.h) / 2, w: BRICK.w, h: BRICK.h };
const MORTAR = "#454545";
const DARK = "#17161b";

/** Horizontal joints, then the vertical joints of every row (every other row is shifted by half a brick). */
function mortarPath(): string {
  const parts: string[] = [];
  for (let row = -3; row <= 3; row++) {
    const y = PREMIUM_WALL_HOLE.y + row * BRICK.h;
    parts.push(`M0 ${y}H${WIDTH}`, `M0 ${y + BRICK.h}H${WIDTH}`);
    const shift = row % 2 === 0 ? 0 : BRICK.w / 2;
    for (let col = -3; col <= 4; col++) {
      const x = PREMIUM_WALL_HOLE.x + shift + col * BRICK.w;
      if (x > 0 && x < WIDTH) parts.push(`M${x} ${y}v${BRICK.h}`);
    }
  }
  return parts.join("");
}
const MORTAR_PATH = mortarPath();

export function PremiumWallTile() {
  const { tx } = useLanguage();
  const hole = PREMIUM_WALL_HOLE;
  const eyeY = hole.y + hole.h / 2;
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
        <rect data-part="hole" x={hole.x} y={hole.y} width={hole.w} height={hole.h} fill={DARK} stroke={MORTAR} strokeWidth="1.5" />
        {[-6, 6].map((dx) => (
          <g key={dx} data-part="eye">
            <ellipse cx={WIDTH / 2 + dx} cy={eyeY} rx="4.5" ry="3.8" fill="#fff" />
            {/* pupils a little down and to the right */}
            <circle cx={WIDTH / 2 + dx + 1.1} cy={eyeY + 0.8} r="2" fill="#000" />
          </g>
        ))}
      </svg>
    </PlayerStateFrame>
  );
}
