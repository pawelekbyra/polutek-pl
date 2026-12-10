/** @vitest-environment jsdom */
// patron zone: the wall tile of a signed-in viewer without Premium (owner's choice: someone peeking through).
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/components/LanguageContext", () => ({ useLanguage: () => ({ tx: (pl: string) => pl, language: "pl" }) }));

import { PREMIUM_WALL_HOLE, PremiumWallTile } from "@/app/components/PremiumWallTile";

describe("PremiumWallTile", () => {
  afterEach(cleanup);

  it("two eyes in one hole, no words and no picture", () => {
    render(<PremiumWallTile />);
    const wall = screen.getByTestId("premium-wall");
    expect(wall.getAttribute("aria-label")).toBe("Film w Strefie Premium");
    expect(wall.querySelectorAll('[data-part="hole"]')).toHaveLength(1);
    expect(wall.querySelectorAll('[data-part="eye"]')).toHaveLength(2);
    expect(wall.textContent).toBe("");
    expect(wall.querySelector("image, img")).toBeNull();
  });

  it("the hole is exactly one brick, in the middle of the tile", () => {
    render(<PremiumWallTile />);
    const wall = screen.getByTestId("premium-wall");
    const [, , width, height] = wall.getAttribute("viewBox")!.split(" ").map(Number);
    const { x, y, w, h } = PREMIUM_WALL_HOLE;
    expect(x + w / 2).toBe(width! / 2);
    expect(y + h / 2).toBe(height! / 2);
    const mortar = wall.querySelector("path")!.getAttribute("d")!;
    // joints on all four sides of the hole, none through it
    for (const joint of [`M0 ${y}H`, `M0 ${y + h}H`, `M${x} ${y}v${h}`, `M${x + w} ${y}v${h}`]) expect(mortar).toContain(joint);
    const verticals = [...mortar.matchAll(/M([\d.]+) ([\d.-]+)v/g)].map((m) => [Number(m[1]), Number(m[2])]);
    expect(verticals.filter(([vx, vy]) => vy === y && vx! > x && vx! < x + w)).toEqual([]);
  });
});
