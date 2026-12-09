/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";

import Footer from "@/app/components/Footer";
import { LanguageProvider } from "@/app/components/LanguageContext";
import SocialIcons from "@/app/components/footer/SocialIcons";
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

  it("keeps the glyphs quiet (15px, block) inside a 32px hit area", () => {
    render(<SocialIcons groupLabel="Social" links={SOCIAL_LINKS} />);
    const link = screen.getByRole("link", { name: "Instagram" });
    const svg = link.querySelector("svg");
    expect(svg?.getAttribute("width")).toBe("15");
    expect(svg?.getAttribute("height")).toBe("15");
    expect(svg?.getAttribute("class")).toContain("block");
    expect(link.className).toContain("h-8");
    expect(link.className).toContain("w-8");
  });
});
