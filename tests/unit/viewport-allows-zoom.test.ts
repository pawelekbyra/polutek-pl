import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (p: string) => readFileSync(join(root, p), "utf8");

describe("pinch zoom is allowed (WCAG 1.4.4)", () => {
  const layout = read("app/layout.tsx");
  const viewportBlock = layout.slice(layout.indexOf("export const viewport"), layout.indexOf("export default"));

  it("the viewport export keeps width, initial scale and fit, and sets no zoom limits", () => {
    expect(viewportBlock).toMatch(/width:\s*"device-width"/);
    expect(viewportBlock).toMatch(/initialScale:\s*1/);
    expect(viewportBlock).toMatch(/viewportFit:\s*"cover"/);
    expect(viewportBlock).toMatch(/themeColor:/);
    expect(viewportBlock).not.toMatch(/userScalable|maximumScale|minimumScale/);
  });

  it("no JS zoom lock is mounted", () => {
    expect(layout).not.toContain("ZoomLock");
  });
});

describe("touch fields stay at 16px so iOS does not zoom on focus", () => {
  const css = read("app/globals.css");

  it("globals.css forces >= 16px for text fields on coarse pointers, with an opt-out for larger ones", () => {
    const m = css.match(/@media \(pointer: coarse\) \{\s*input:not\([^)]*\)[^{]*\{\s*font-size: 16px !important;/);
    expect(m).not.toBeNull();
    expect(css).toContain("textarea:not([data-field-large])");
    expect(css).toContain("select:not([data-field-large])");
  });

  it("fields opting out with data-field-large really are larger than 16px", () => {
    for (const [file, size] of [
      ["app/components/support/TipAmountStep.tsx", "text-[22px]"],
      ["app/components/support/TipPayStep.tsx", "text-[28px]"],
      ["app/components/auth/ProfileSection.tsx", "text-[18px]"],
    ] as const) {
      const src = read(file);
      expect(src).toContain("data-field-large");
      expect(src).toContain(size);
    }
  });

  it("keeps touch-action: manipulation on buttons and links (no 300ms tap delay)", () => {
    expect(css).toMatch(/button,\s*a,\s*\[role="button"\],\s*label\s*\{\s*touch-action: manipulation;/);
  });
});
