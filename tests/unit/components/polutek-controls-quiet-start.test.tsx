/** @vitest-environment jsdom */

import React from "react";
import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const media = vi.hoisted(() => ({
  state: {} as Record<string, unknown>,
  el: null as unknown as HTMLElement,
  hide: vi.fn(),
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
  return {
    Captions: Box,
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
    useMediaPlayer: () => ({ textTracks: (media.state.textTracks as unknown[]) ?? [], el: media.el, controls: { hide: media.hide } }),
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

/** Quiet start (app/components/player/quiet-start.ts): an autostarted video shows no controls until the viewer acts. */
describe("PolutekControls: quiet start", () => {
  const visible = (container: HTMLElement) => container.querySelector(".mc-controls")!.classList.contains("mc-controls--visible");
  const playingState = { controlsVisible: true, started: true, paused: false, ended: false, autoPlayError: false, error: null };

  beforeEach(() => {
    document.documentElement.lang = "pl";
    media.el = document.createElement("div");
    media.hide.mockClear();
    media.state = { ...playingState };
  });
  afterEach(cleanup);

  it("hides the controls from the first frame of an autostarted video, even though the player reports them visible", () => {
    const { container } = render(<PolutekControls quietStart />);
    expect(visible(container)).toBe(false);
    expect(container.querySelector(".pp-wm")).toBeNull(); // the address overlay is off (SHOW_PLAYER_WATERMARK = false)
    expect(media.hide).toHaveBeenCalledWith(0); // the player's own state follows
  });

  it("hides them while the video is still loading (before it has started)", () => {
    media.state = { ...playingState, started: false, paused: true };
    const { container } = render(<PolutekControls quietStart />);
    expect(visible(container)).toBe(false);
  });

  it("shows them on the viewer's tap and then follows the player's own idle logic", () => {
    const { container, rerender } = render(<PolutekControls quietStart />);
    act(() => {
      media.el.dispatchEvent(new Event("pointerup", { bubbles: true }));
    });
    expect(visible(container)).toBe(true);
    media.state = { ...playingState, controlsVisible: false }; // the idle timer ran out
    rerender(<PolutekControls quietStart />);
    expect(visible(container)).toBe(false);
    media.state = { ...playingState, controlsVisible: true }; // a later action, no longer quiet
    rerender(<PolutekControls quietStart />);
    expect(visible(container)).toBe(true);
  });

  it("keyboard and focus show them (accessibility); a finger's move does not, a mouse's does", () => {
    const keyed = render(<PolutekControls quietStart />);
    act(() => {
      media.el.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
    });
    expect(visible(keyed.container)).toBe(true);
    cleanup();
    const moved = render(<PolutekControls quietStart />);
    const move = (pointerType: string) => {
      const event = new Event("pointermove", { bubbles: true });
      Object.defineProperty(event, "pointerType", { value: pointerType });
      act(() => {
        media.el.dispatchEvent(event);
      });
    };
    move("touch");
    expect(visible(moved.container)).toBe(false);
    move("mouse");
    expect(visible(moved.container)).toBe(true);
  });

  it.each([
    ["paused after it had started", { paused: true }],
    ["ended", { ended: true }],
    ["autoplay refused", { started: false, paused: true, autoPlayError: { muted: true } }],
    ["a media error", { error: { code: 4 } }],
  ])("shows them when the video is %s", (_name, patch) => {
    media.state = { ...playingState, ...patch };
    const { container } = render(<PolutekControls quietStart />);
    expect(visible(container)).toBe(true);
  });

  it("a player that does not start by itself (embed) behaves as before", () => {
    media.state = { ...playingState, started: false, paused: true };
    const { container } = render(<PolutekControls />);
    expect(visible(container)).toBe(true);
    expect(media.hide).not.toHaveBeenCalled();
  });

  it("stays visible once released, even if the player is paused and resumed", () => {
    const { container, rerender } = render(<PolutekControls quietStart />);
    media.state = { ...playingState, paused: true };
    rerender(<PolutekControls quietStart />);
    expect(visible(container)).toBe(true);
    media.state = { ...playingState }; // resumed: the player's own timer decides again, not "quiet"
    rerender(<PolutekControls quietStart />);
    expect(visible(container)).toBe(true);
  });
});
