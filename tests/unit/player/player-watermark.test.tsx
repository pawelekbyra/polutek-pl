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
      expect(r).toContain("transition: transform .36s var(--mc-ease);");
      expect(rule("  .mc-bottom")).toContain("transition: transform .36s var(--mc-ease), visibility 0s linear .36s;");
      expect(css).toContain(".mc-controls--visible .pp-wm { transform: translateY(0); }");
      expect(css).toMatch(/prefers-reduced-motion:reduce\)\s*\{\s*\.mc-scrim, \.mc-bottom, \.pp-wm,/);
    });

    it("scales with the player: font from its width, gaps from its short side, right edge on the fullscreen icon", () => {
      const r = rule("  .mc-controls");
      expect(r).toContain("--pp-wm-font: clamp(10px, 1.8cqw, 32px);");
      expect(r).toContain("--pp-wm-gap-visible: calc(var(--pp-wm-font) * .7);");
      expect(r).toContain("--pp-wm-gap-hidden: calc(var(--pp-wm-font) * .55);");
      expect(r).toContain("--pp-wm-descent: calc(var(--pp-wm-font) * .15);");
      expect(r).toContain("--pp-wm-icon-top: calc(var(--mc-row) / 2 - 10px);");
      expect(r).toContain("--pp-wm-right: max(10px, calc(var(--mc-pad-x) + (var(--mc-btn) - 20px) / 2));");
      expect(r).toContain("container-type: size;");
      // 708px wide player -> 12.7px letters
      expect(Math.min(32, Math.max(10, 708 * 0.018))).toBeCloseTo(12.74, 1);
    });

    it("stands just above the icon row and rests low at the bottom edge (owner 2026-12-06: the first version was too high)", () => {
      // The same arithmetic as the CSS, for a 708px wide player with the 40px desktop row and 6px bottom padding.
      const font = Math.min(32, Math.max(10, 708 * 0.018));
      const row = 40, padB = 6, iconTop = row / 2 - 10;
      const gapVisible = font * 0.7, gapHidden = font * 0.55, descent = font * 0.15;
      const H = row + padB;
      const boxBottomVisible = H - iconTop + gapVisible - descent; // from the frame's bottom edge
      const baselineVisible = boxBottomVisible + descent;
      const iconTopFromBottom = H - iconTop;
      // letters 8-10px above the top of the icons (the first version: about 17px)
      expect(baselineVisible - iconTopFromBottom).toBeGreaterThanOrEqual(8);
      expect(baselineVisible - iconTopFromBottom).toBeLessThanOrEqual(10);
      // hidden: the bar box moved down by H; translateY(gapVisible - gapHidden - iconTop) is negative, i.e. a lift
      const baselineHidden = baselineVisible - H - (gapVisible - gapHidden - iconTop);
      expect(baselineHidden).toBeCloseTo(gapHidden, 6);
      // letters 6-8px above the bottom edge (the first version: about 13px)
      expect(baselineHidden).toBeGreaterThanOrEqual(6);
      expect(baselineHidden).toBeLessThanOrEqual(8);
    });

    it("keeps the captions above the address in both states", () => {
      expect(rule(".polutek-vidstack-player .vds-captions")).toContain(
        "bottom: calc(var(--pp-wm-gap-hidden, 6px) - var(--pp-wm-descent, 1px) + var(--pp-wm-font, 12px) + 4px);",
      );
      expect(rule(".polutek-vidstack-player[data-controls] .vds-captions")).toContain(
        "bottom: calc(var(--mc-row, 40px) + var(--mc-pad-b, 6px) - var(--pp-wm-icon-top, 10px) + var(--pp-wm-gap-visible, 9px) - var(--pp-wm-descent, 2px) + var(--pp-wm-font, 12px) + 4px);",
      );
    });
  });
});
