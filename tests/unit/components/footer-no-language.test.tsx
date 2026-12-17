/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import path from "node:path";
import React from "react";

import Footer from "@/app/components/Footer";
import { LanguageProvider } from "@/app/components/LanguageContext";

afterEach(cleanup);

describe("Footer (bottom bar)", () => {
  it("has no language picker: the language is chosen in the topbar only", () => {
    const { container } = render(
      <LanguageProvider forcedLanguage="pl" initialLanguage="pl">
        <Footer />
      </LanguageProvider>,
    );
    expect(container.querySelector("[aria-haspopup='listbox']")).toBeNull();
    expect(screen.queryByRole("listbox")).toBeNull();
    expect(screen.queryByText(/Język|Language/)).toBeNull();
  });

  it("keeps the brand name and both legal links", () => {
    render(
      <LanguageProvider forcedLanguage="pl" initialLanguage="pl">
        <Footer />
      </LanguageProvider>,
    );
    expect(screen.getByText("WWW.PAWELPERFECT.COM")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Regulamin" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Polityka prywatności" })).toBeTruthy();
  });

  it("keeps the brand centred on desktop with equal flexible side columns, no language picker", () => {
    const source = readFileSync(path.join(process.cwd(), "app/components/Footer.tsx"), "utf8");
    expect(source).not.toMatch(/LanguageSwitcher|useSwitchLanguage/);
    expect(source).toMatch(/md:flex-1 md:justify-start/);
    expect(source).toMatch(/md:flex-1 md:justify-end/);
  });

  it("the navbar still owns the language picker", () => {
    const navbar = readFileSync(path.join(process.cwd(), "app/components/Navbar.tsx"), "utf8");
    expect(navbar).toMatch(/<LanguageSwitcher[^>]*variant="icon"/);
  });
});
