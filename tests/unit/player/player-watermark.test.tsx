/** @vitest-environment jsdom */

import React from "react";
import { cleanup, render } from "@testing-library/react";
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
 * The site address overlay (owner 2026-12-06: replaces the watermark burned into the HLS files), fixed in the top-right
 * corner of the player since 2026-12-08: outside the sliding control bar, the same place whether the controls are shown
 * or hidden (app/globals.css "Player watermark overlay").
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
    expect(PLAYER_WATERMARK_TEXT).toBe("WWW.POLUTEK.COM");
    for (const lang of ["pl", "en", "de"]) {
      document.documentElement.lang = lang;
      const view = render(<PolutekControls />);
      const marks = view.getAllByTestId("player-watermark");
      expect(marks).toHaveLength(1);
      expect(marks[0].textContent).toBe("WWW.POLUTEK.COM");
      expect(marks[0].getAttribute("aria-hidden")).toBe("true");
      expect(marks[0].className).toBe("pp-wm");
      expect(marks[0].getAttribute("style")).toBeNull(); // no measured inline sizes
      // not in the accessible tree, no role, nothing focusable
      expect(marks[0].querySelector("a, button, [tabindex]")).toBeNull();
      cleanup();
    }
  });

  it("is a direct child of the controls box, outside the sliding bar, painted before the captions and the bar", () => {
    const view = render(<PolutekControls />);
    const mark = view.getByTestId("player-watermark");
    const controls = mark.parentElement!;
    expect(controls.classList.contains("mc-controls")).toBe(true);
    expect(mark.closest(".mc-bottom")).toBeNull();
    expect(mark.nextElementSibling).toBe(view.getByTestId("captions"));
    expect(view.getByTestId("captions").parentElement).toBe(controls);
  });

  it("does not change when the controls hide or show", () => {
    const view = render(<PolutekControls />);
    const snapshot = () => {
      const mark = view.getByTestId("player-watermark");
      return { parent: mark.parentElement, html: mark.outerHTML };
    };
    const shown = snapshot();
    media.state = { ...media.state, controlsVisible: false };
    view.rerender(<PolutekControls />);
    expect(view.getByTestId("player-watermark").closest(".mc-controls")!.classList.contains("mc-controls--visible")).toBe(false);
    expect(snapshot()).toEqual(shown);
    media.state = { ...media.state, controlsVisible: true, paused: true };
    view.rerender(<PolutekControls />);
    expect(snapshot()).toEqual(shown);
  });

  describe("CSS (app/globals.css)", () => {
    const css = readFileSync(join(process.cwd(), "app/globals.css"), "utf8");
    const rule = (selector: string) => {
      const at = css.indexOf(`${selector} {`);
      expect(at, selector).toBeGreaterThan(-1);
      return css.slice(at, css.indexOf("}", at));
    };

    it("Safari older than 16 (iPhone 7) gets the same corner and size without cq units", () => {
      const start = css.indexOf("@supports not (width: 1cqh) {");
      expect(start).toBeGreaterThan(css.indexOf("@container (min-width: 600px)"));
      const old = css.slice(start, css.indexOf("/* Fullscreen on a phone", start));
      expect(old).toContain("--pp-wm-font: clamp(11px, 1.4vw, 30px);");
      expect(old).toContain("--pp-wm-inset-top: max(3px, .45vw);");
      expect(old).toContain("--pp-wm-inset-right: max(5px, .7vw);");
      expect(old.slice(old.indexOf("{"))).not.toMatch(/\dcq/);
      expect(css).toMatch(/bottom: 12px;[^\n]*\r?\n\s*bottom: max\(12px, 3cqmin\);/);
    });

    it("is inert: no pointer events, not selectable, never wraps", () => {
      const r = rule("  .pp-wm");
      expect(r).toContain("pointer-events:none;");
      expect(r).toContain("user-select:none;");
      expect(r).toContain("white-space:nowrap;");
    });

    it("stands still in the top-right corner: no transform, no transition, no state-dependent rule", () => {
      const r = rule("  .pp-wm");
      expect(r).toContain("top: calc(var(--pp-wm-inset-top) - var(--pp-wm-font) * .15);");
      expect(r).toContain("right: calc(var(--pp-wm-inset-right) - var(--pp-wm-font) * .1 - var(--pp-wm-track));");
      expect(r).not.toMatch(/\sbottom:|\stransform:|transition/); // text-transform:uppercase is fine
      expect(css).not.toMatch(/mc-controls--visible[^{]*\.pp-wm/);
      expect(css).not.toMatch(/--pp-wm-(fit|gap|icon|descent|right)/);
      expect(r).toContain("font-size: var(--pp-wm-font);");
      expect(r).toContain("line-height: 1;");
      // fullscreen adds the notch insets
      const fs = rule("  .polutek-vidstack-player[data-fullscreen] .pp-wm");
      expect(fs).toContain("env(safe-area-inset-top, 0px)");
      expect(fs).toContain("env(safe-area-inset-right, 0px)");
    });

    it("letters follow the player height, the gap the shorter side; players 600px+ get bigger letters and gaps", () => {
      const r = rule("  .mc-controls");
      expect(r).toContain("--pp-wm-font: clamp(11px, 2.5cqh, 30px);");
      expect(r).toContain("--pp-wm-inset-top: max(3px, .8cqmin);");
      expect(r).toContain("--pp-wm-inset-right: max(5px, 1.2cqmin);");
      expect(r).toContain("container-type: size;");
      const wide = css.slice(css.indexOf("@container (min-width: 600px)"));
      expect(wide).toMatch(/^@container \(min-width: 600px\) \{\s*\.pp-wm \{/);
      expect(wide.slice(0, 260)).toContain("--pp-wm-font: clamp(13px, 3.3cqh, 31px);");
      expect(wide.slice(0, 260)).toContain("--pp-wm-inset-top: max(6px, 1.4cqmin);");
      expect(wide.slice(0, 260)).toContain("--pp-wm-inset-right: max(9px, 2cqmin);");
      const size = (w: number, h: number) => {
        const big = w >= 600;
        const m = Math.min(w, h);
        return {
          font: big ? Math.min(31, Math.max(13, h * 0.033)) : Math.min(30, Math.max(11, h * 0.025)),
          top: big ? Math.max(6, m * 0.014) : Math.max(3, m * 0.008),
          right: big ? Math.max(9, m * 0.02) : Math.max(5, m * 0.012),
        };
      };
      expect(size(390, 219)).toEqual({ font: 11, top: 3, right: 5 }); // phone
      expect(size(708, 398).font).toBeCloseTo(13.13, 2); // desktop window
      expect([size(708, 398).top, size(708, 398).right]).toEqual([6, 9]);
      expect(size(1920, 1080).font).toBe(31); // 1080p fullscreen
      expect(size(1920, 1080).right).toBeCloseTo(21.6, 6);
      // the right gap is always larger than the top one (rounded corner)
      for (const [w, h] of [[708, 398], [390, 219], [1920, 1080]]) expect(size(w, h).right).toBeGreaterThan(size(w, h).top);
    });

    it("Hero's rounded desktop card (data-player-slot, 1024px+, 22px corner) pulls the mark clear of it", () => {
      expect(css).toMatch(/@media \(min-width: 1024px\) \{\s*\[data-player-slot\] \.pp-wm \{/);
      const start = css.indexOf("@media (min-width: 1024px) {");
      expect(start, "rule not found").toBeGreaterThan(css.indexOf("@container (min-width: 600px)"));
      expect(start).toBeLessThan(css.indexOf("@supports not (width: 1cqh)"));
      const block = css.slice(start, css.indexOf("@supports not (width: 1cqh)", start));
      // a bigger floor than the plain desktop gap above (6px / 9px), same cqmin scaling for large players
      expect(block).toContain("--pp-wm-inset-top: max(16px, 1.4cqmin);");
      expect(block).toContain("--pp-wm-inset-right: max(19px, 2cqmin);");
    });

    it("captions keep their own place at the bottom, above the bar when it is shown", () => {
      expect(rule(".polutek-vidstack-player .vds-captions")).toContain("bottom: max(12px, 3cqmin);");
      expect(rule(".polutek-vidstack-player[data-controls] .vds-captions")).toContain(
        "bottom: calc(var(--mc-row, 36px) + var(--mc-pad-b, 0px) + 16px);",
      );
    });
  });
});
