/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";

import Footer from "@/app/components/Footer";
import { LanguageProvider } from "@/app/components/LanguageContext";
import SocialIcons, { GLYPH_HEIGHT, ICON_HEIGHT, iconInkHeight, iconShift, iconSize, TEXT_CAP_HEIGHT } from "@/app/components/footer/SocialIcons";
import { SOCIAL_LINKS, type SocialLink } from "@/app/components/footer/social-links";

afterEach(cleanup);

describe("footer social icons", () => {
  it("lists Instagram, Facebook, YouTube, TikTok and X in one config, all without URLs for now", () => {
    expect(SOCIAL_LINKS.map((link) => link.label)).toEqual(["Instagram", "Facebook", "YouTube", "TikTok", "X"]);
    expect(SOCIAL_LINKS.every((link) => link.href === null)).toBe(true);
  });

  it("renders in the footer with a translated group label", () => {
    render(
      <LanguageProvider forcedLanguage="pl" initialLanguage="pl">
        <Footer />
      </LanguageProvider>,
    );
    expect(screen.getByRole("list", { name: "Media społecznościowe" })).toBeTruthy();
    for (const name of ["Instagram", "Facebook", "YouTube", "TikTok", "X"]) {
      expect(screen.getByRole("link", { name })).toBeTruthy();
    }
  });

  it("uses the English group label in English", () => {
    render(
      <LanguageProvider forcedLanguage="en" initialLanguage="en">
        <Footer />
      </LanguageProvider>,
    );
    expect(screen.getByRole("list", { name: "Social media" })).toBeTruthy();
  });

  it("inert mode (href null): clickable, click is prevented, nothing opens", () => {
    render(<SocialIcons groupLabel="Social" links={SOCIAL_LINKS} />);
    const link = screen.getByRole("link", { name: "Instagram" });
    expect(link.getAttribute("href")).toBe("#");
    expect(link.getAttribute("target")).toBeNull();
    // fireEvent returns false when preventDefault was called.
    expect(fireEvent.click(link)).toBe(false);
  });

  it("live mode (href set): a normal external link in a new tab", () => {
    const links: SocialLink[] = [
      { id: "instagram", label: "Instagram", href: "https://www.instagram.com/example" },
      { id: "x", label: "X", href: null },
    ];
    render(<SocialIcons groupLabel="Social" links={links} />);
    const live = screen.getByRole("link", { name: "Instagram" });
    expect(live.getAttribute("href")).toBe("https://www.instagram.com/example");
    expect(live.getAttribute("target")).toBe("_blank");
    expect(live.getAttribute("rel")).toBe("noopener noreferrer");
    expect(fireEvent.click(live)).toBe(true);
    expect(screen.getByRole("link", { name: "X" }).getAttribute("href")).toBe("#");
  });

  it("shows 18px icons, each sized so that all four look equally big", () => {
    expect(ICON_HEIGHT).toBe(18);
    expect(iconInkHeight("facebook")).toBe(18); // round mark: the full height
    expect(iconInkHeight("instagram")).toBeCloseTo(16.89, 2); // square: a bit lower
    expect(iconInkHeight("x")).toBeCloseTo(16.89, 2);
    expect(iconInkHeight("youtube")).toBeCloseTo(15.23, 2); // wide: lower still
    // ink height = svg size * glyph height / 24 (simple-icons glyph bboxes)
    for (const id of ["instagram", "facebook", "youtube", "tiktok", "x"] as const) {
      expect((iconSize(id) * GLYPH_HEIGHT[id]) / 24).toBeCloseTo(iconInkHeight(id), 1);
    }
    expect(iconSize("youtube")).toBeCloseTo(21.62, 2);
  });

  it("centres every icon on the middle of the capital letters", () => {
    // The svg bottom sits on the baseline; the ink centre then has to land TEXT_CAP_HEIGHT/2 above it (+0.25px nudge).
    const bottomGapPx = { instagram: 0, facebook: 0.033, youtube: 3.194, tiktok: 0, x: 0 };
    for (const id of ["instagram", "facebook", "youtube", "tiktok", "x"] as const) {
      const inkCentreAboveBaseline = bottomGapPx[id] + iconInkHeight(id) / 2 - iconShift(id);
      expect(inkCentreAboveBaseline).toBeCloseTo(TEXT_CAP_HEIGHT / 2 - 0.25, 1);
    }
  });

  it("on a phone pulls the name up so both visible gaps of the stacked footer are equal", () => {
    render(
      <LanguageProvider forcedLanguage="pl" initialLanguage="pl">
        <Footer />
      </LanguageProvider>,
    );
    const column = screen.getByRole("list", { name: "Media społecznościowe" }).parentElement;
    expect(column?.className).toContain("max-md:-mb-[7.25px]");
  });

  it("renders block svgs on the baseline with the hit area as padding of the link", () => {
    render(<SocialIcons groupLabel="Social" links={SOCIAL_LINKS} />);
    const link = screen.getByRole("link", { name: "Instagram" });
    const svg = link.querySelector("svg");
    expect(svg?.getAttribute("width")).toBe("16.89");
    expect(svg?.getAttribute("height")).toBe("16.89");
    expect(svg?.getAttribute("class")).toContain("block");
    expect(link.className).toContain("py-[11px]");
    // phone: the touch target grows to 44px with an invisible pseudo-element, the layout does not
    expect(link.className).toContain("max-md:after:-top-2");
    expect(link.className).toContain("max-md:after:-bottom-1");
    expect(screen.getByRole("list", { name: "Social" }).className).toContain("items-baseline");
  });
});
