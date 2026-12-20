import { describe, it, expect } from "vitest";
import { tidyWrap } from "@/lib/i18n/typography";

const NBSP = " ";

describe("tidyWrap", () => {
  it("glues one- and two-letter words to the next word (Polish)", () => {
    expect(tidyWrap("zgodę na otrzymywanie w domu", "pl")).toBe(`zgodę na${NBSP}otrzymywanie w${NBSP}domu`);
  });
  it("glues every short word in a run of them, and only words that start after a non-letter", () => {
    expect(tidyWrap("i a w domu", "pl")).toBe(`i${NBSP}a${NBSP}w${NBSP}domu`);
    expect(tidyWrap("dom na górze", "pl")).toBe(`dom na${NBSP}górze`);
    // The tail of a longer word ("om"), a word after a digit ("5ab") or after a letter outside the BMP is not a short word.
    expect(tidyWrap("dom domu", "pl")).toBe("dom domu");
    expect(tidyWrap("5ab cd", "pl")).toBe("5ab cd");
    expect(tidyWrap("\u{1D400}ab cd", "en")).toBe("\u{1D400}ab cd");
    expect(tidyWrap("(w domu)", "pl")).toBe(`(w${NBSP}domu)`);
  });
  it("uses no regex lookbehind (Safari < 16.4 rejects the whole script)", async () => {
    const { readFileSync } = await import("node:fs");
    expect(readFileSync("lib/i18n/typography.ts", "utf8")).not.toMatch(/\(\?<[=!]/);
    expect(readFileSync("lib/video-chapters.ts", "utf8")).not.toMatch(/\(\?<[=!]/);
  });
  it("does not glue to very long words (keeps the unbreakable unit narrow)", () => {
    expect(tidyWrap("zu Benachrichtigungsmitteilungen", "de")).toBe("zu Benachrichtigungsmitteilungen");
  });
  it("keeps French punctuation on its line", () => {
    expect(tidyWrap("Voulez-vous vous abonner ?", "fr")).toBe(`Voulez-vous vous abonner${NBSP}?`);
    expect(tidyWrap("Détails : {0} et {1}.", "fr")).toBe(`Détails${NBSP}: {0} et${NBSP}{1}.`);
  });
  it("optionally keeps the last two words together (no widow)", () => {
    expect(tidyWrap("o nowościach mailowych", "pl", { widow: true })).toBe(`o${NBSP}nowościach${NBSP}mailowych`);
    expect(tidyWrap("Subscribing means news.", "en")).toBe("Subscribing means news.");
  });
  it("leaves Chinese untouched (CSS line-break handles it)", () => {
    expect(tidyWrap("订阅即表示您同意。", "zh", { widow: true })).toBe("订阅即表示您同意。");
  });
});
