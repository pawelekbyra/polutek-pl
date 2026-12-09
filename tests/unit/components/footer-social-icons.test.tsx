/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";

import Footer from "@/app/components/Footer";
import { LanguageProvider } from "@/app/components/LanguageContext";
import SocialIcons, { GLYPH_HEIGHT, ICON_CAP_HEIGHT, iconShift, iconSize } from "@/app/components/footer/SocialIcons";
import { SOCIAL_LINKS, type SocialLink } from "@/app/components/footer/social-links";

afterEach(cleanup);

describe("footer social icons", () => {
  it("lists Instagram, Facebook, YouTube and X in one config, all without URLs for now", () => {
    expect(SOCIAL_LINKS.map((link) => link.label)).toEqual(["Instagram", "Facebook", "YouTube", "X"]);
    expect(SOCIAL_LINKS.every((link) => link.href === null)).toBe(true);
  });

  it("renders in the footer with a translated group label", () => {
    render(
      <LanguageProvider forcedLanguage="pl" initialLanguage="pl">
        <Footer />
      </LanguageProvider>,
    );
    expect(screen.getByRole("list", { name: "Media społecznościowe" })).toBeTruthy();
    for (const name of ["Instagram", "Facebook", "YouTube", "X"]) {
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

  it("sizes every glyph so its INK is as tall as the 9px caps of the footer text", () => {
    // simple-icons glyph heights inside the 24x24 viewBox (getBBox): ink height = size * glyph / 24 = cap height.
    for (const id of ["instagram", "facebook", "youtube", "x"] as const) {
      expect((iconSize(id) * GLYPH_HEIGHT[id]) / 24).toBeCloseTo(ICON_CAP_HEIGHT, 1);
    }
    expect(iconSize("instagram")).toBe(9);
    expect(iconSize("youtube")).toBeCloseTo(12.77, 1); // wide glyph, 3.5 units of empty space above and below
    // YouTube is centred in its viewBox: it is pushed down by the empty space so the ink rests on the baseline.
    expect(iconShift("youtube")).toBeCloseTo(1.88, 1);
    expect(iconShift("instagram")).toBe(0);
  });

  it("on a phone pulls the name up so both visible gaps of the stacked footer are equal", () => {
    render(
      <LanguageProvider forcedLanguage="pl" initialLanguage="pl">
        <Footer />
      </LanguageProvider>,
    );
    const column = screen.getByRole("list", { name: "Media społecznościowe" }).parentElement;
    expect(column?.className).toContain("max-md:-mb-[9.5px]");
    expect(column?.className).toContain("max-md:[@media(min-resolution:2.5dppx)]:-mb-[9.6px]");
  });

  it("renders block svgs on the baseline with the hit area as padding of the link", () => {
    render(<SocialIcons groupLabel="Social" links={SOCIAL_LINKS} />);
    const link = screen.getByRole("link", { name: "Instagram" });
    const svg = link.querySelector("svg");
    expect(svg?.getAttribute("width")).toBe("9");
    expect(svg?.getAttribute("height")).toBe("9");
    expect(svg?.getAttribute("class")).toContain("block");
    expect(link.className).toContain("py-[11.5px]");
    // phone: the touch target grows to 44px with an invisible pseudo-element, the layout does not
    expect(link.className).toContain("max-md:after:-top-2");
    expect(link.className).toContain("max-md:after:-bottom-1");
    expect(screen.getByRole("list", { name: "Social" }).className).toContain("items-baseline");
  });
});
