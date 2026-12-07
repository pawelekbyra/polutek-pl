/** @vitest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const media = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  chapters: [] as { cue: { startTime: number }; label: string; selected: boolean }[],
  chapterTitle: "",
  toggleCaptions: vi.fn(),
  changeQuality: vi.fn(),
  changePlaybackRate: vi.fn(),
  enterPictureInPicture: vi.fn(),
  exitPictureInPicture: vi.fn(),
}));

vi.mock("@vidstack/react", async () => {
  const ReactModule = await import("react");
  const Box = ({ children }: { children?: React.ReactNode }) => ReactModule.createElement("div", null, children);
  const Btn = ({ children, ...props }: Record<string, unknown> & { children?: React.ReactNode }) =>
    ReactModule.createElement(
      "button",
      {
        type: "button",
        "aria-label": props["aria-label"] as string,
        title: props.title as string | undefined,
        className: props.className as string | undefined,
      },
      children,
    );
  // Chapters: without a chapters track Vidstack hands the render function one empty cue (a single segment).
  const Chapters = ({ children }: { children: (cues: unknown[], ref: () => void) => React.ReactNode }) =>
    ReactModule.createElement("div", null, children([{ startTime: 0 }], () => undefined));
  const slider = { Root: Box, Track: Box, TrackFill: Box, Thumb: Box, Progress: Box, Preview: Box, Value: Box, Chapters, ChapterTitle: Box };
  const Captions = ({ className }: { className?: string }) => ReactModule.createElement("div", { className, "data-testid": "captions" });
  return {
    Captions,
    FullscreenButton: Btn,
    Gesture: Box,
    MuteButton: Btn,
    PlayButton: Btn,
    Time: ({ className }: { className?: string }) => ReactModule.createElement("span", { className }),
    TimeSlider: slider,
    VolumeSlider: slider,
    isTrackCaptionKind: (track: { kind: string }) => track.kind === "subtitles" || track.kind === "captions",
    useMediaState: (name: string) => media.state[name],
    useMediaRemote: () => ({
      toggleCaptions: media.toggleCaptions,
      changeQuality: media.changeQuality,
      changePlaybackRate: media.changePlaybackRate,
      enterPictureInPicture: media.enterPictureInPicture,
      exitPictureInPicture: media.exitPictureInPicture,
    }),
    useMediaPlayer: () => ({ textTracks: (media.state.textTracks as unknown[]) ?? [] }),
    useChapterOptions: () => media.chapters,
    useChapterTitle: () => media.chapterTitle,
  };
});
vi.mock("@vidstack/react/icons", () => {
  const icon = () => null;
  // Play and replay get a marker so the tests can tell which glyph the centre button shows.
  const marked = (id: string) => {
    const MarkedIcon = (props: { className?: string }) =>
      React.createElement("svg", { "data-testid": id, className: props.className, "aria-hidden": "true" });
    return MarkedIcon;
  };
  return {
    ChaptersIcon: icon, FullscreenExitIcon: icon, FullscreenIcon: icon, MuteIcon: icon,
    PauseIcon: icon, PlayIcon: marked("play-icon"), ReplayIcon: marked("replay-icon"),
    VolumeHighIcon: icon, VolumeLowIcon: icon,
  };
});

import PolutekControls from "@/app/components/player/PolutekControls";
import { PLAYER_WATERMARK_TEXT } from "@/lib/brand";
import {
  chipClearanceGap,
  fitWatermark,
  isWideWatermark,
  restInkLeft,
  textInkPerPx,
  watermarkMaxFontPx,
  watermarkWideFontPx,
  WATERMARK_MIN_FONT_PX,
} from "@/app/components/player/watermark-fit";

/**
 * The site address overlay (owner 2026-12-06: replaces the watermark burned into the HLS files). It rides the control
 * bar's slide and rests at the frame's bottom edge while the controls are hidden (app/globals.css "Player watermark
 * overlay"); its state is Vidstack's controlsVisible, the same one the bar uses.
 */
describe("PlayerWatermark in PolutekControls", () => {
  beforeEach(() => {
    document.documentElement.lang = "pl";
    media.chapters = [];
    media.state = {
      paused: false, waiting: false, ended: false, muted: false, volume: 1, canSetVolume: true,
      canFullscreen: true, fullscreen: false, controlsVisible: true,
      hasCaptions: true, textTrack: { kind: "subtitles", language: "pl", mode: "showing" }, textTracks: [],
    };
  });
  afterEach(() => cleanup());

  it("renders the untranslated address once, decorative and inert", () => {
    expect(PLAYER_WATERMARK_TEXT).toBe("WWW.PAWELPERFECT.COM");
    for (const lang of ["pl", "en", "de"]) {
      document.documentElement.lang = lang;
      const view = render(<PolutekControls />);
      const marks = view.getAllByTestId("player-watermark");
      expect(marks).toHaveLength(1);
      expect(marks[0].textContent).toBe("WWW.PAWELPERFECT.COM");
      expect(marks[0].getAttribute("aria-hidden")).toBe("true");
      expect(marks[0].className).toBe("pp-wm");
      // not in the accessible tree, no role, nothing focusable
      expect(marks[0].querySelector("a, button, [tabindex]")).toBeNull();
      cleanup();
    }
  });

  it("sits inside the sliding control box, before the bar (menus and the time chip paint over it)", () => {
    const view = render(<PolutekControls />);
    const mark = view.getByTestId("player-watermark");
    const bottom = mark.parentElement!;
    expect(bottom.className).toBe("mc-bottom");
    expect(bottom.firstElementChild).toBe(mark);
    expect(mark.nextElementSibling?.className).toBe("mc-bar");
  });

  it("follows the controls state: --visible above the bar, hidden = resting at the bottom edge", () => {
    const view = render(<PolutekControls />);
    const controls = () => view.getByTestId("player-watermark").closest(".mc-controls")!;
    expect(controls().classList.contains("mc-controls--visible")).toBe(true);
    media.state = { ...media.state, controlsVisible: false };
    view.rerender(<PolutekControls />);
    expect(controls().classList.contains("mc-controls--visible")).toBe(false);
    // still rendered (it does not disappear with the controls)
    expect(view.getByTestId("player-watermark").textContent).toBe("WWW.PAWELPERFECT.COM");
    // paused: Vidstack forces controlsVisible on, so the mark is above the bar again
    media.state = { ...media.state, controlsVisible: true, paused: true };
    view.rerender(<PolutekControls />);
    expect(controls().classList.contains("mc-controls--visible")).toBe(true);
  });

  it("puts the captions in the same container (they share its cq units and stay above the address)", () => {
    const view = render(<PolutekControls />);
    const captions = view.getByTestId("captions");
    expect(captions.className).toBe("vds-captions");
    expect(captions.parentElement?.className).toContain("mc-controls");
    expect(view.getByTestId("player-watermark").closest(".mc-controls")).toBe(captions.parentElement);
  });

  describe("CSS (app/globals.css)", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    const rule = (selector: string) => {
      const at = css.indexOf(`${selector} {`);
      expect(at, selector).toBeGreaterThan(-1);
      return css.slice(at, css.indexOf("}", at));
    };

    it("is inert: no pointer events, not selectable, never wraps", () => {
      const r = rule("  .pp-wm");
      expect(r).toContain("pointer-events:none;");
      expect(r).toContain("user-select:none;");
      expect(r).toContain("white-space:nowrap;");
      expect(r).toContain("visibility:visible;"); // stays visible while the bar box is visibility:hidden
    });

    it("moves with the bar: same duration and curve, counter-move only while hidden, reduced motion respected", () => {
      const r = rule("  .pp-wm");
      expect(r).toContain("bottom: calc(100% - var(--pp-wm-icon-top) + var(--pp-wm-gap-visible) - var(--pp-wm-descent));");
      expect(r).toContain("transform: translateY(calc(var(--pp-wm-gap-visible) - var(--pp-wm-gap-hidden) - var(--pp-wm-icon-top)));");
      expect(r).toContain("line-height: 1;");
      // letter size and right edge fitted to the control group (PlayerWatermark.tsx), CSS size as the fallback
      expect(r).toContain("font-size: var(--pp-wm-fit-font, var(--pp-wm-font));");
      expect(r).toContain("right: var(--pp-wm-fit-right, var(--pp-wm-right));");
      expect(r).toContain("transition: transform .36s var(--mc-ease);");
      expect(rule("  .mc-bottom")).toContain("transition: transform .36s var(--mc-ease), visibility 0s linear .36s;");
      expect(css).toContain(".mc-controls--visible .pp-wm { transform: translateY(0); }");
      expect(css).toMatch(/prefers-reduced-motion:reduce\)\s*\{\s*\.mc-scrim, \.mc-bottom, \.pp-wm,/);
    });

    it("fallback size from the player width; gaps follow the letters shown, never below the 12.8px-letter values", () => {
      const r = rule("  .mc-controls");
      expect(r).toContain("--pp-wm-font: clamp(10px, 1.8cqw, 32px);");
      expect(r).toContain("--pp-wm-gap-base: max(var(--pp-wm-fit-font, var(--pp-wm-font)), 12.8px);");
      // wide players: lifted above the time chip when the letters reach over the progress track (PlayerWatermark.tsx)
      expect(r).toContain("--pp-wm-gap-visible: max(calc(var(--pp-wm-gap-base) * .7), var(--pp-wm-fit-clear, 0px));");
      expect(r).toContain("--pp-wm-gap-hidden: calc(var(--pp-wm-gap-base) * .55);");
      expect(r).toContain("--pp-wm-descent: calc(var(--pp-wm-fit-font, var(--pp-wm-font)) * .15);");
      expect(r).toContain("--pp-wm-icon-top: calc(var(--mc-row) / 2 - 10px);");
      expect(r).toContain("--pp-wm-right: max(10px, calc(var(--mc-pad-x) + (var(--mc-btn) - 20px) / 2));");
      expect(r).toContain("container-type: size;");
      // 708px wide player -> 12.7px letters
      expect(Math.min(32, Math.max(10, 708 * 0.018))).toBeCloseTo(12.74, 1);
    });

    it.each([
      ["708px player, fitted to the group", 12.17],
      ["phone, 9px minimum", 9],
      ["fullscreen fallback before the first measurement", 32],
    ])("stands just above the icon row and rests low at the bottom edge (%s)", (_label, font) => {
      // The same arithmetic as the CSS, with the 36px desktop row and no bottom padding.
      const row = 36, padB = 0, iconTop = row / 2 - 10;
      const base = Math.max(font, 12.8);
      const gapVisible = base * 0.7, gapHidden = base * 0.55, descent = font * 0.15;
      const H = row + padB;
      const boxBottomVisible = H - iconTop + gapVisible - descent; // from the frame's bottom edge
      const baselineVisible = boxBottomVisible + descent;
      const iconTopFromBottom = H - iconTop;
      // letters 8-10px above the top of the icons (the first version: about 17px); more only for the large fallback
      expect(baselineVisible - iconTopFromBottom).toBeGreaterThanOrEqual(8);
      if (font <= 12.8) expect(baselineVisible - iconTopFromBottom).toBeLessThanOrEqual(10);
      // hidden: the bar box moved down by H; translateY(gapVisible - gapHidden - iconTop) is negative, i.e. a lift
      const baselineHidden = baselineVisible - H - (gapVisible - gapHidden - iconTop);
      expect(baselineHidden).toBeCloseTo(gapHidden, 6);
      // letters 6-8px above the bottom edge (the first version: about 13px)
      expect(baselineHidden).toBeGreaterThanOrEqual(6);
      if (font <= 12.8) expect(baselineHidden).toBeLessThanOrEqual(8);
    });

    it("keeps the captions above the address in both states", () => {
      expect(rule(".polutek-vidstack-player .vds-captions")).toContain(
        "bottom: calc(var(--pp-wm-gap-hidden, 6px) - var(--pp-wm-descent, 1px) + var(--pp-wm-fit-font, var(--pp-wm-font, 12px)) + 4px);",
      );
      expect(rule(".polutek-vidstack-player[data-controls] .vds-captions")).toContain(
        "bottom: calc(var(--mc-row, 40px) + var(--mc-pad-b, 6px) - var(--pp-wm-icon-top, 10px) + var(--pp-wm-gap-visible, 9px) - var(--pp-wm-descent, 2px) + var(--pp-wm-fit-font, var(--pp-wm-font, 12px)) + 4px);",
      );
    });
  });
});

describe("watermark-fit: the address as wide as the right control group (owner 2026-12-06)", () => {
  // Geist-like metrics measured at 100px: 1600px advance without spacing, ink from 0.5px to 1598px
  const ink = textInkPerPx({ width: 1600, actualBoundingBoxLeft: -0.5, actualBoundingBoxRight: 1598 }, 20, 100, 0.04);

  it("reads the text ink per 1px of font with the letter-spacing after every character", () => {
    // 19 gaps of 4px between the glyphs, the trailing 4px plus the 2px bearing after the last glyph
    expect(ink.width).toBeCloseTo((1598 + 19 * 4 - 0.5) / 100, 6);
    expect(ink.rightGap).toBeCloseTo((1600 + 20 * 4 - (1598 + 19 * 4)) / 100, 6);
  });

  it("makes the letters span the group exactly: left on the sound icon, right on the fullscreen icon", () => {
    // a 708px player: group ink from x=505 to x=688, the bar box ends at x=708
    const fit = fitWatermark({ inkLeft: 505, inkRight: 688, boxRight: 708, ink, minFont: WATERMARK_MIN_FONT_PX, maxFont: watermarkMaxFontPx(708) })!;
    expect(fit.fontSize).toBeCloseTo(183 / ink.width, 1);
    expect(fit.fontSize).toBeGreaterThan(10);
    expect(fit.fontSize).toBeLessThan(11.5);
    const boxRight = 708 - fit.right;
    const letterRight = boxRight - ink.rightGap * fit.fontSize;
    const letterLeft = letterRight - ink.width * fit.fontSize;
    expect(Math.abs(letterRight - 688)).toBeLessThan(0.2);
    expect(Math.abs(letterLeft - 505)).toBeLessThan(0.2);
  });

  it("clamps the size (9px minimum, the former width-based size as the maximum) and keeps the right edge", () => {
    const narrow = fitWatermark({ inkLeft: 300, inkRight: 360, boxRight: 375, ink, minFont: 9, maxFont: watermarkMaxFontPx(375) })!;
    expect(narrow.fontSize).toBe(9);
    expect(375 - narrow.right - ink.rightGap * 9).toBeCloseTo(360, 1);
    const wide = fitWatermark({ inkLeft: 0, inkRight: 1000, boxRight: 1020, ink, minFont: 9, maxFont: watermarkMaxFontPx(708) })!;
    expect(wide.fontSize).toBeCloseTo(12.74, 2);
    expect(1020 - wide.right - ink.rightGap * wide.fontSize).toBeCloseTo(1000, 1);
    expect(watermarkMaxFontPx(1920)).toBe(32);
    expect(watermarkMaxFontPx(300)).toBe(10);
  });

  it("does nothing until the group is laid out", () => {
    expect(fitWatermark({ inkLeft: 0, inkRight: 0, boxRight: 0, ink, minFont: 9, maxFont: 12 })).toBeNull();
  });

  it("ignores the volume slider sliding out on hover (the group grows to the left)", () => {
    expect(restInkLeft(441, 76)).toBe(517);
    expect(restInkLeft(517, 0)).toBe(517);
  });
});

describe("watermark-fit: larger letters on wide players and in fullscreen (owner 2026-12-07)", () => {
  const ink = textInkPerPx({ width: 1600, actualBoundingBoxLeft: -0.5, actualBoundingBoxRight: 1598 }, 20, 100, 0.04);

  it("is wide from 1200px or in fullscreen with a mouse; the 708px window and phones are not", () => {
    expect(isWideWatermark({ width: 708, fullscreen: false, finePointer: true })).toBe(false);
    expect(isWideWatermark({ width: 1199, fullscreen: false, finePointer: true })).toBe(false);
    expect(isWideWatermark({ width: 1200, fullscreen: false, finePointer: true })).toBe(true);
    expect(isWideWatermark({ width: 1920, fullscreen: true, finePointer: true })).toBe(true);
    expect(isWideWatermark({ width: 1024, fullscreen: true, finePointer: true })).toBe(true);
    // a phone in landscape fullscreen keeps the group-wide size
    expect(isWideWatermark({ width: 844, fullscreen: true, finePointer: false })).toBe(false);
    expect(isWideWatermark({ width: 375, fullscreen: false, finePointer: false })).toBe(false);
  });

  it("sizes the letters from the player height: 2.5 %, at most 32px", () => {
    expect(watermarkWideFontPx(1080)).toBeCloseTo(27, 6);
    expect(watermarkWideFontPx(720)).toBeCloseTo(18, 6);
    expect(watermarkWideFontPx(1440)).toBe(32);
    expect(watermarkWideFontPx(2160)).toBe(32);
  });

  it("fullscreen 1920x1080: 27px letters, right edge still on the fullscreen icon, sticking out to the left", () => {
    // the group is as wide as in the window (about 12px letters), the bar box ends at x=1920
    const group = { inkLeft: 1717, inkRight: 1900, boxRight: 1920 };
    const inGroup = fitWatermark({ ...group, ink, minFont: 9, maxFont: watermarkMaxFontPx(1920) })!;
    expect(inGroup.fontSize).toBeLessThan(12);
    const fit = fitWatermark({ ...group, ink, minFont: 9, maxFont: watermarkMaxFontPx(1920), floorFont: watermarkWideFontPx(1080) })!;
    expect(fit.fontSize).toBe(27);
    const letterRight = 1920 - fit.right - ink.rightGap * fit.fontSize;
    expect(Math.abs(letterRight - 1900)).toBeLessThan(0.02);
    expect(fit.inkLeft).toBeCloseTo(1900 - ink.width * 27, 1);
    expect(fit.inkLeft).toBeLessThan(group.inkLeft);
  });

  it("never goes below the group-wide size and never above the width-based maximum", () => {
    // a group wider than the height-based size needs: the group wins
    const big = fitWatermark({ inkLeft: 1000, inkRight: 1900, boxRight: 1920, ink, minFont: 9, maxFont: 32, floorFont: 18 })!;
    expect(big.fontSize).toBeGreaterThan(18);
    // a portrait monitor (1080x1920 fullscreen): height says 32, the 1.8 % width maximum caps it at 19.44
    const tall = fitWatermark({ inkLeft: 877, inkRight: 1060, boxRight: 1080, ink, minFont: 9, maxFont: watermarkMaxFontPx(1080), floorFont: watermarkWideFontPx(1920) })!;
    expect(tall.fontSize).toBeCloseTo(19.44, 2);
    // without floorFont nothing changes (window, phone)
    const plain = fitWatermark({ inkLeft: 505, inkRight: 688, boxRight: 708, ink, minFont: 9, maxFont: watermarkMaxFontPx(708) })!;
    const zero = fitWatermark({ inkLeft: 505, inkRight: 688, boxRight: 708, ink, minFont: 9, maxFont: watermarkMaxFontPx(708), floorFont: 0 })!;
    expect(zero).toEqual(plain);
  });

  it("lifts the letters above the time chip only when they reach over the progress track", () => {
    // chip top 26px above the icon top: the baseline goes 6px above the chip
    expect(chipClearanceGap({ lettersLeft: 1500, trackRight: 1650, chipTop: 1026, iconTop: 1052 })).toBe(32);
    // letters end right of the track (window, phone): no lift
    expect(chipClearanceGap({ lettersLeft: 1700, trackRight: 1650, chipTop: 1026, iconTop: 1052 })).toBe(0);
    expect(chipClearanceGap({ lettersLeft: 1650, trackRight: 1650, chipTop: 1026, iconTop: 1052 })).toBe(0);
    // a chip below the icon top never lowers the address
    expect(chipClearanceGap({ lettersLeft: 0, trackRight: 10, chipTop: 1070, iconTop: 1052 })).toBe(0);
  });

  it("the lifted gap keeps the hidden resting position (the counter-move uses the same gap)", () => {
    const font = 27, row = 36, iconTop = row / 2 - 10, H = row;
    const base = Math.max(font, 12.8);
    const gapHidden = base * 0.55;
    for (const gapVisible of [base * 0.7, 32]) {
      const baselineVisible = H - iconTop + gapVisible;
      const baselineHidden = baselineVisible - H - (gapVisible - gapHidden - iconTop);
      expect(baselineHidden).toBeCloseTo(gapHidden, 6);
    }
  });
});
