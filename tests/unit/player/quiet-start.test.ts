import { describe, it, expect } from "vitest";
import { controlsRequired, isQuietStart, isReleasingEvent } from "@/app/components/player/quiet-start";

const playing = { quietStart: true, released: false, started: true, paused: false, ended: false, autoPlayError: false, error: false };

describe("quiet start of the player controls", () => {
  it("an autostarted video has no controls from the first frame, loading or playing", () => {
    expect(isQuietStart({ ...playing, started: false, paused: true })).toBe(true); // before the first frame
    expect(isQuietStart(playing)).toBe(true);
  });

  it("the viewer's first action ends it", () => {
    expect(isQuietStart({ ...playing, released: true })).toBe(false);
  });

  it("paused after it had started, ended, refused autoplay and errors always show them", () => {
    expect(isQuietStart({ ...playing, paused: true })).toBe(false);
    expect(isQuietStart({ ...playing, ended: true })).toBe(false);
    expect(isQuietStart({ ...playing, started: false, paused: true, autoPlayError: true })).toBe(false);
    expect(isQuietStart({ ...playing, error: true })).toBe(false);
    expect(controlsRequired({ started: false, paused: true, ended: false, autoPlayError: false, error: false })).toBe(false);
  });

  it("a player that does not start by itself (embed) is never quiet", () => {
    expect(isQuietStart({ ...playing, quietStart: false, started: false, paused: true })).toBe(false);
  });

  it("tap, click, key and focus release it; a finger's move does not, a mouse's does", () => {
    for (const type of ["pointerup", "touchend", "keydown", "focusin"]) expect(isReleasingEvent({ type })).toBe(true);
    expect(isReleasingEvent({ type: "pointermove", pointerType: "touch" })).toBe(false);
    expect(isReleasingEvent({ type: "pointermove", pointerType: "mouse" })).toBe(true);
    expect(isReleasingEvent({ type: "pointerdown" })).toBe(false);
  });
});
