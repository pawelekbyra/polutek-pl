/** @vitest-environment jsdom */

import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlayerCover } from "@/app/components/player/PlayerCover";
import {
  LAST_FRAME_MAX_AGE_MS,
  captureLastFrame,
  clearLastFrame,
  paintLastFrame,
  peekLastFrame,
} from "@/app/components/player/last-frame-handoff";
import { SPINNER_DELAY_MS, endLoaderWait, loaderElapsedMs, spinnerDelayMs } from "@/app/components/player/loader-epoch";
import { PlayerLoadingState, PlayerStartLoading } from "@/app/components/PlayerLoadingState";
import { readFileSync } from "node:fs";
import path from "node:path";

// The cover of the player until its first frame and the last frame kept across a switch
// (docs/architecture/public-shell-and-player.md, "Okładka i ostatnia klatka").

const drawImage = vi.fn();
beforeEach(() => {
  drawImage.mockClear();
  // jsdom has no 2D canvas.
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(() => ({ drawImage }) as never);
  clearLastFrame();
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function fakeVideo(over: Partial<{ videoWidth: number; videoHeight: number; readyState: number }> = {}) {
  const video = document.createElement("video");
  Object.defineProperty(video, "videoWidth", { value: over.videoWidth ?? 1920 });
  Object.defineProperty(video, "videoHeight", { value: over.videoHeight ?? 1080 });
  Object.defineProperty(video, "readyState", { value: over.readyState ?? 4 });
  return video;
}

describe("PlayerCover", () => {
  it("shows the first frame, framed like the video, never interactive or announced", () => {
    render(<PlayerCover src="https://video.example/h/t/id/v1/first-frame.jpg" fallbackSrc="/thumb.jpg" />);
    const img = screen.getByTestId("player-cover-image") as HTMLImageElement;
    expect(img.getAttribute("src")).toBe("https://video.example/h/t/id/v1/first-frame.jpg");
    expect(img.className).toBe("pp-cover-media");
    expect(img.getAttribute("alt")).toBe("");
    expect(screen.getByTestId("player-cover").getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByTestId("player-cover").className).not.toContain("pp-cover--hidden");
  });

  it("falls back to the thumbnail when the first frame is missing or fails, and to nothing after that", () => {
    const { rerender } = render(<PlayerCover src={null} fallbackSrc="/thumb.jpg" />);
    expect(screen.getByTestId("player-cover-image").getAttribute("src")).toBe("/thumb.jpg");
    rerender(<PlayerCover src="https://video.example/f.jpg" fallbackSrc="/thumb.jpg" />);
    fireEvent.error(screen.getByTestId("player-cover-image"));
    expect(screen.getByTestId("player-cover-image").getAttribute("src")).toBe("/thumb.jpg");
    fireEvent.error(screen.getByTestId("player-cover-image"));
    expect(screen.queryByTestId("player-cover-image")).toBeNull();
  });

  it("fades out (class) once the first frame plays", () => {
    render(<PlayerCover src="/f.jpg" hidden />);
    expect(screen.getByTestId("player-cover").className).toContain("pp-cover--hidden");
    expect(screen.getByTestId("player-cover").getAttribute("data-cover-state")).toBe("hidden");
  });

  it("asks for the main video's cover with high priority", () => {
    render(<PlayerCover src="/f.jpg" priority />);
    expect(screen.getByTestId("player-cover-image").getAttribute("fetchpriority")).toBe("high");
  });

  it("paints the kept last frame of the previous video under the new cover", () => {
    expect(captureLastFrame(fakeVideo())).toBe(true);
    drawImage.mockClear();
    render(<PlayerCover src="/next.jpg" />);
    const canvas = screen.getByTestId("player-cover-last-frame") as HTMLCanvasElement;
    expect(drawImage).toHaveBeenCalledTimes(1);
    expect([canvas.width, canvas.height]).toEqual([1280, 720]);
    // The image is above the canvas (DOM order): once it paints, the old frame is covered.
    const layers = Array.from(screen.getByTestId("player-cover").children).map((el) => el.getAttribute("data-testid"));
    expect(layers).toEqual(["player-cover-last-frame", "player-cover-image"]);
  });
});

describe("last-frame handoff", () => {
  it("keeps a frame only from an element that has one, and keeps the earlier frame otherwise", () => {
    expect(captureLastFrame(null)).toBe(false);
    expect(captureLastFrame(fakeVideo({ readyState: 1 }))).toBe(false);
    expect(captureLastFrame(fakeVideo({ videoWidth: 0 }))).toBe(false);
    expect(peekLastFrame()).toBeNull();
    expect(captureLastFrame(fakeVideo({ videoWidth: 640, videoHeight: 360 }), 1000)).toBe(true);
    const kept = peekLastFrame(1000);
    expect([kept?.width, kept?.height]).toEqual([640, 360]);
    expect(captureLastFrame(fakeVideo({ readyState: 0 }), 1500)).toBe(false);
    expect(peekLastFrame(1500)).toBe(kept);
  });

  it("forgets a frame that is too old, or on request", () => {
    captureLastFrame(fakeVideo(), 0);
    expect(peekLastFrame(LAST_FRAME_MAX_AGE_MS)).not.toBeNull();
    expect(peekLastFrame(LAST_FRAME_MAX_AGE_MS + 1)).toBeNull();
    captureLastFrame(fakeVideo(), 0);
    clearLastFrame();
    expect(paintLastFrame(document.createElement("canvas"), 0)).toBe(false);
  });

  it("survives a canvas that refuses to draw (nothing kept, nothing thrown)", () => {
    drawImage.mockImplementationOnce(() => {
      throw new Error("SecurityError");
    });
    expect(captureLastFrame(fakeVideo())).toBe(false);
    expect(peekLastFrame()).toBeNull();
  });
});

describe("start-up spinner delay across handovers", () => {
  it("counts the ~450 ms from the first view of the video's wait, not from each new element", () => {
    endLoaderWait("v1");
    expect(loaderElapsedMs("v1", 10_000)).toBe(0);
    expect(loaderElapsedMs("v1", 10_300)).toBe(300);
    expect(spinnerDelayMs(300)).toBe(SPINNER_DELAY_MS - 300);
    expect(spinnerDelayMs(900)).toBeLessThan(0);
    endLoaderWait("v1");
    expect(loaderElapsedMs("v1", 20_000)).toBe(0);
    // a wait from long ago is a new wait
    expect(loaderElapsedMs("v1", 90_000)).toBe(0);
  });

  it("a later view (PremiumWrapper -> VideoPlayer) shows the spinner without a new delay", () => {
    vi.spyOn(Date, "now").mockReturnValue(50_000);
    endLoaderWait("v2");
    render(<PlayerStartLoading waitKey="v2" />);
    cleanup();
    vi.spyOn(Date, "now").mockReturnValue(50_600);
    render(<PlayerStartLoading waitKey="v2" />);
    const spinner = screen.getByTestId("player-start-loading").querySelector(".polutek-start-loader-spinner") as HTMLElement;
    expect(spinner.style.animationDelay).toBe("-150ms");
  });

  it("the start-up view is transparent: the cover (or last frame) shows through, never a black box", () => {
    const source = readFileSync(path.join(process.cwd(), "app/components/PlayerLoadingState.tsx"), "utf8");
    expect(source).toMatch(/\.polutek-start-loader \{[^}]*background:transparent/);
    expect(source).not.toMatch(/\.polutek-start-loader \{[^}]*background:#000/);
  });

  it("the access-check loading view shows the kept last frame under its spinner", async () => {
    captureLastFrame(fakeVideo());
    await act(async () => {
      render(<PlayerLoadingState waitKey="v3" />);
    });
    expect(screen.getByTestId("player-cover-last-frame")).toBeTruthy();
    expect(screen.getByTestId("player-start-loading")).toBeTruthy();
  });
});
