/** @vitest-environment jsdom */
// patron zone: the wall tile of a signed-in viewer without Premium (owner's choice: whole wall, gold padlock).
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/app/components/LanguageContext", () => ({ useLanguage: () => ({ tx: (pl: string) => pl, language: "pl" }) }));

import { PremiumWallTile } from "@/app/components/PremiumWallTile";

describe("PremiumWallTile", () => {
  afterEach(cleanup);

  it("one padlock, the PREMIUM bar and no picture", () => {
    render(<PremiumWallTile />);
    const wall = screen.getByTestId("premium-wall");
    expect(wall.getAttribute("aria-label")).toBe("Film w Strefie Premium");
    expect(wall.querySelectorAll('[data-part="padlock"]')).toHaveLength(1);
    expect(wall.textContent).toBe("PREMIUM");
    // the only picture is the padlock itself, never the video's thumbnail
    expect(wall.querySelectorAll("image, img")).toHaveLength(1);
    expect(wall.querySelector("image")?.getAttribute("href")).toBe("/premium-padlock-v3.webp");
  });
});
