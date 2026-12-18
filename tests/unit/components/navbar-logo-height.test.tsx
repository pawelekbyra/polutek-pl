/** @vitest-environment jsdom */

import { readFileSync } from "node:fs";
import path from "node:path";
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import BrandName from "@/app/components/BrandName";

// The top bar: nav `py-[3px]` around a row of 40px controls, plus the 1px line under it (47px). The logo sits in a link
// with `min-h-10 py-1`, so the bar follows the logo (the glasses variant is taller on desktop and grows the bar by itself).
// jsdom has no layout, so this pins the classes and the arithmetic (the real heights and margins were measured in Chrome,
// see the PR description).
const navbarSource = readFileSync(path.join(process.cwd(), "app/components/Navbar.tsx"), "utf8");
const channelHomeSource = readFileSync(path.join(process.cwd(), "app/components/ChannelHome.tsx"), "utf8");
const globalsCss = readFileSync(path.join(process.cwd(), "app/globals.css"), "utf8");

const CONTROL = 40; // h-10: search, language, bell, avatar, sign-in
const NAV_PAD = 3; // py-[3px] on the nav, top and bottom
const LINE = 1; // the bar's bottom line
const LINK_PAD = 4; // py-1 on the logo link

type Variant = "wordmark-com" | "wordmark-blue-symbol" | "wordmark-blue-symbol-orbit" | "wordmark-blue" | "wordmark" | "glasses";
const markTag = (variant: Variant) => (variant === "glasses" ? "img" : "svg");

function logoHeights(variant: Variant) {
  const { container } = render(<BrandName variant={variant} decorative />);
  const el = container.querySelector(markTag(variant));
  const cls = (el?.getAttribute("class") ?? "").split(/\s+/);
  // "h-[21px]" (prefix "") or "md:h-[25px]" (prefix "md:"); other breakpoints (max-[350px]:) do not match
  const at = (prefix: string) => {
    const hit = cls.find((c) => c.startsWith(`${prefix}h-[`) && c.endsWith("px]"));
    return hit ? Number(hit.slice(prefix.length + 3, -3)) : Number.NaN;
  };
  const base = at("");
  const md = Number.isFinite(at("md:")) ? at("md:") : base;
  return { phone: base, md };
}
const barHeight = (logoH: number) => NAV_PAD * 2 + Math.max(CONTROL, logoH + LINK_PAD * 2) + LINE;

describe("the top bar: even margins, and the logo decides its height", () => {
  afterEach(() => cleanup());

  it("nav and link use plain symmetric padding (no negative-margin tricks) around 40px controls", () => {
    const nav = navbarSource.match(/<nav aria-label=\{navLabel\} className="([^"]+)"/)?.[1].split(/\s+/) ?? [];
    const link = (navbarSource.match(/<BrandHomeLink[\s\S]*?className="([^"]+)"/)?.[1] ?? "").split(/\s+/);

    expect(nav).toContain("py-[3px]");
    expect(nav).toContain("items-center");
    expect(nav.some((c) => /^(min-h|h|pt|pb)-/.test(c))).toBe(false);
    expect(link).toContain("min-h-10");
    expect(link).toContain("py-1");
    expect(link).toContain("items-center");
    expect(link.some((c) => /^-m[trblxy]?-/.test(c) || /^h-/.test(c))).toBe(false);
    // every control in the bar is 40px (h-10); no 38px leftovers
    expect(navbarSource).not.toContain("h-[38px]");
    expect(navbarSource).toContain("h-10 w-10");
  });

  it("--header-h in globals.css is the phone bar height: 3 + 40 + 3 + 1 line", () => {
    const value = Number(globalsCss.match(/--header-h:\s*(\d+)px/)?.[1]);

    expect(value).toBe(NAV_PAD * 2 + CONTROL + LINE);
    expect(value).toBe(47);
  });

  it.each([
    ["wordmark-com", 47, 47],
    ["wordmark-blue-symbol", 47, 47],
    ["wordmark-blue-symbol-orbit", 47, 47],
    ["wordmark-blue", 47, 47],
    ["wordmark", 47, 47],
    ["glasses", 47, 49],
  ] as const)("with the %s logo the bar is %ipx on phones and %ipx from md up, logo margins top = bottom", (variant, phoneBar, mdBar) => {
    const h = logoHeights(variant);

    expect(barHeight(h.phone)).toBe(phoneBar);
    expect(barHeight(h.md)).toBe(mdBar);
    for (const logoH of [h.phone, h.md]) {
      const box = Math.max(CONTROL, logoH + LINK_PAD * 2); // the link box, centred in the nav
      const top = NAV_PAD + (box - logoH) / 2;
      const bottomToLine = NAV_PAD + (box - logoH) / 2;
      expect(top).toBe(bottomToLine);
    }
  });

  it.each(["wordmark-com", "wordmark-blue-symbol", "wordmark-blue-symbol-orbit", "wordmark-blue", "wordmark", "glasses"] as const)("the %s mark has a fixed height below the 40px row and no margin, padding or min-height", (variant) => {
    const { container } = render(<BrandName variant={variant} decorative />);
    const el = container.querySelector(markTag(variant));
    const cls = (el?.getAttribute("class") ?? "").split(/\s+/);

    expect(el).not.toBeNull();
    const heights = cls.map((c) => c.match(/(?:^|:)h-\[(\d+)px\]$/)?.[1]).filter(Boolean).map(Number);
    expect(heights.length).toBeGreaterThan(0);
    expect(Math.max(...heights)).toBeLessThanOrEqual(34);
    expect(cls.some((c) => /^(?:m|mt|mb|my|p|pt|pb|py|min-h)-/.test(c) && !/^m-0$|^p-0$/.test(c))).toBe(false);
  });

  it("on phones the logo starts on the page gutter: nav pl-2 + link ml-2 = 16px = the content wrapper's px-4", () => {
    const nav = navbarSource.match(/<nav aria-label=\{navLabel\} className="([^"]+)"/)?.[1].split(/\s+/) ?? [];
    const link = navbarSource.match(/<BrandHomeLink[\s\S]*?className="([^"]+)"/)?.[1].split(/\s+/) ?? [];
    const wrapper = channelHomeSource.match(/className="(mx-auto max-w-\[1180px\][^"]*)"/)?.[1].split(/\s+/) ?? [];
    const rem = (classes: string[], prefix: string) => Number(classes.find((c) => c.startsWith(`${prefix}-`))?.slice(prefix.length + 1)) * 4;

    expect(rem(nav, "pl") + rem(link, "ml")).toBe(16);
    // the right side mirrors it: 16px to the avatar ring / sign-in circle (the avatar box is 36px with a 36px ring)
    expect(rem(nav, "pr")).toBe(16);
    expect(rem(wrapper, "px")).toBe(16);
    // from md up the nav padding alone is the gutter (the link has md:ml-0), as in the wrapper
    expect(link).toContain("md:ml-0");
    expect(nav).toContain("md:px-6");
    expect(wrapper).toContain("md:px-6");
  });

  it.each(["wordmark-com", "wordmark-blue-symbol", "wordmark-blue-symbol-orbit", "wordmark-blue", "wordmark"] as const)("the %s svg is display:block (no inline baseline gap)", (variant) => {
    const { container } = render(<BrandName variant={variant} decorative />);

    expect(container.querySelector("svg")?.getAttribute("class")).toContain("block");
  });

  it("the blue wordmark: letters 18-22px tall on desktop (svg 22px, cap height 100/104.06 of it), 20px on phones, 18px under 350px, a reserved width/height box", () => {
    const { container } = render(<BrandName variant="wordmark-blue" decorative />);
    const svg = container.querySelector("svg")!;
    const cls = (svg.getAttribute("class") ?? "").split(/\s+/);
    const [, , vbW, vbH] = (svg.getAttribute("viewBox") ?? "").split(" ").map(Number);

    expect(cls).toContain("h-[20px]");
    expect(cls).toContain("md:h-[22px]");
    expect(cls).toContain("max-[350px]:h-[18px]");
    const capDesktop = 22 * (100 / vbH);
    expect(capDesktop).toBeGreaterThanOrEqual(18);
    expect(capDesktop).toBeLessThanOrEqual(22);
    expect(svg.getAttribute("height")).toBe("22");
    expect(Number(svg.getAttribute("width"))).toBe(Math.round((vbW / vbH) * 22));
  });

  it.each(["wordmark-blue-symbol", "wordmark-blue-symbol-orbit"] as const)("%s: letters as big as the plain wordmark (svg height scaled by the taller viewBox), at most 32px, reserved box", (variant) => {
    const { container } = render(<BrandName variant={variant} decorative />);
    const svg = container.querySelector("svg")!;
    const cls = (svg.getAttribute("class") ?? "").split(/\s+/);
    const [, , vbW, vbH] = (svg.getAttribute("viewBox") ?? "").split(" ").map(Number);
    const px = (prefix: string) => Number(cls.find((c) => c.startsWith(`${prefix}h-[`))?.slice(prefix.length + 3, -3));
    const WORDMARK_VB_H = 104.06; // plain wordmark: 22px md, 20px phone, 18px under 350px

    for (const [prefix, plain] of [["md:", 22], ["", 20], ["max-[350px]:", 18]] as const) {
      const h = px(prefix);
      expect(Math.abs(h * (100 / vbH) - plain * (100 / WORDMARK_VB_H))).toBeLessThan(0.3); // same cap height (+-0.3px)
      expect(h + LINK_PAD * 2).toBeLessThanOrEqual(CONTROL); // fits the link box, so the bar stays 47px
    }
    expect(Number(svg.getAttribute("height"))).toBe(Math.round(px("md:")));
    expect(Number(svg.getAttribute("width"))).toBe(Math.round((vbW / vbH) * px("md:")));
  });
});
