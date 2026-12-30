"use client";
// patron zone (docs/architecture/patron-zone.md): the thumbnail of a Premium video (or Premium premiere) for a
// signed-in viewer without Premium. A whole brick wall with the owner's yellow padlock (public/premium-padlock-v6.webp: v4 in a deeper gold, owner 2026-12-30) and
// a black PREMIUM bar along the bottom. Guests keep the sign-in wall (AccessLockOverlay). The video's picture is not drawn at all.
import React from "react";
import { useLanguage } from "./LanguageContext";
import { PlayerStateFrame } from "./PlayerStateFrame";

// The whole wall is one drawing, so it scales with the tile. Units are the pixels of the 145x82 desktop tile. The rows
// sit 13 units below the middle, so no mortar line runs along the bottom or the sides of the padlock (owner, 2026-12-26).
const WIDTH = 145;
const HEIGHT = 82;
const BRICK = { w: 29, h: 14.25 };
const MIDDLE = { x: (WIDTH - BRICK.w) / 2, y: (HEIGHT - BRICK.h) / 2 + 13 };
const MORTAR = "#454545";
/** The padlock's main colour; the PREMIUM lettering must match it (owner, 2026-12-30). */
const GOLD = "#f3ae0c";

/** Horizontal joints, then the vertical joints of every row (every other row is shifted by half a brick). */
function mortarPath(): string {
  const parts: string[] = [];
  for (let row = -4; row <= 3; row++) {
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
        {/* the owner's padlock and layout (2026-12-26): the padlock is centred between the top and the bar, which starts at 68 (14 high).
            The drawing leans 6 degrees to the left; it is turned upright here (owner, same day) and nudged so its outline is centred */}
        <image data-part="padlock" href="/premium-padlock-v6.webp" x={(WIDTH - 34.7) / 2} y={11.3} width="34.7" height="45.4" preserveAspectRatio="xMidYMid meet" transform={`translate(0.8 0.5) rotate(6 ${WIDTH / 2} 34)`} />
        <rect x="-2" y="68" width={WIDTH + 4} height="16" fill="#050505" />
        <text x={WIDTH / 2} y="78.6" textAnchor="middle" fill={GOLD} fontSize="10" fontWeight="900" textLength="59" lengthAdjust="spacingAndGlyphs" style={{ fontFamily: "var(--font-geist-sans, system-ui, sans-serif)" }}>
          PREMIUM
        </text>
      </svg>
    </PlayerStateFrame>
  );
}
