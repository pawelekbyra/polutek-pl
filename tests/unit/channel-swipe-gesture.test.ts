/** @vitest-environment jsdom */
import { describe, expect, it } from "vitest";
import {
  SWIPE_EDGE_GUARD,
  decideRelease,
  directionFromDx,
  isInsideEdgeGuard,
  isSwipeBlockedTarget,
  lockAxis,
  releaseVelocity,
  settleDuration,
} from "@/app/components/channel/swipe/swipe-gesture";

describe("lockAxis", () => {
  it("waits below ~10 px", () => {
    expect(lockAxis(6, 3)).toBe("pending");
    expect(lockAxis(-9, 0)).toBe("pending");
  });
  it("locks horizontal only when the move is clearly sideways", () => {
    expect(lockAxis(14, 4)).toBe("x");
    expect(lockAxis(-30, 10)).toBe("x");
  });
  it("leaves vertical and diagonal moves to the page scroll", () => {
    expect(lockAxis(3, 14)).toBe("y");
    expect(lockAxis(12, 12)).toBe("y");
    expect(lockAxis(14, 12)).toBe("y");
  });
});

describe("edge guard (system back gesture)", () => {
  it("ignores a touch that starts within 20 px of either edge", () => {
    expect(isInsideEdgeGuard(SWIPE_EDGE_GUARD - 1, 390)).toBe(true);
    expect(isInsideEdgeGuard(390 - SWIPE_EDGE_GUARD + 1, 390)).toBe(true);
    expect(isInsideEdgeGuard(40, 390)).toBe(false);
  });
});

describe("decideRelease", () => {
  const W = 400;
  it("a finger moving left shows the next video, right the previous one", () => {
    expect(directionFromDx(-5)).toBe("next");
    expect(directionFromDx(5)).toBe("prev");
  });
  it("commits past 25% of the width", () => {
    expect(decideRelease(-101, 0, W)).toEqual({ commit: true, direction: "next" });
    expect(decideRelease(101, 0, W)).toEqual({ commit: true, direction: "prev" });
  });
  it("snaps back below 25% when slow", () => {
    expect(decideRelease(-99, -0.1, W)).toEqual({ commit: false });
    expect(decideRelease(0, 0, W)).toEqual({ commit: false });
  });
  it("a fast flick commits even over a short distance", () => {
    expect(decideRelease(-40, -0.8, W)).toEqual({ commit: true, direction: "next" });
    expect(decideRelease(30, 0.6, W)).toEqual({ commit: true, direction: "prev" });
  });
  it("a flick needs a minimum distance and the same direction as the drag", () => {
    expect(decideRelease(-10, -2, W)).toEqual({ commit: false });
    expect(decideRelease(-60, 0.9, W)).toEqual({ commit: false });
  });
});

describe("settleDuration and releaseVelocity", () => {
  it("stays within 250-350 ms", () => {
    expect(settleDuration(300, 5, 400)).toBe(250);
    expect(settleDuration(300, 0.2, 400)).toBe(350);
    const calm = settleDuration(200, 0, 400);
    expect(calm).toBeGreaterThanOrEqual(250);
    expect(calm).toBeLessThanOrEqual(350);
  });
  it("measures the speed of the last 100 ms and is zero for a finger that rested", () => {
    const samples = [{ t: 0, x: 0 }, { t: 50, x: -20 }, { t: 100, x: -60 }];
    expect(releaseVelocity(samples, 100)).toBeCloseTo(-0.6, 1);
    expect(releaseVelocity(samples, 400)).toBe(0);
    expect(releaseVelocity([{ t: 0, x: 0 }], 5)).toBe(0);
  });
});

describe("isSwipeBlockedTarget", () => {
  const mount = (html: string) => {
    document.body.innerHTML = `<div id="root">${html}</div>`;
    return document.getElementById("root")!;
  };

  it("blocks form fields, the comment editor, sliders (progress bar, volume), menus and dialogs", () => {
    const root = mount(`
      <textarea id="ta"></textarea><input id="in"/><div id="ce" contenteditable="true"><b id="inner">x</b></div>
      <div id="bar" class="mc-scrub"><span id="thumb"></span></div><div role="slider" id="vol"></div>
      <div role="menu"><button id="item"></button></div><div role="dialog"><p id="dlg"></p></div>
      <div data-no-swipe><i id="marked"></i></div><p id="plain">text</p>`);
    for (const id of ["ta", "in", "ce", "inner", "bar", "thumb", "vol", "item", "dlg", "marked"]) {
      expect(isSwipeBlockedTarget(document.getElementById(id), root), id).toBe(true);
    }
    expect(isSwipeBlockedTarget(document.getElementById("plain"), root)).toBe(false);
  });

  it("blocks anything inside a container that scrolls sideways, but not a clipped one", () => {
    const root = mount(`<div id="carousel" style="overflow-x:auto"><div id="card"></div></div><div id="clip" style="overflow-x:hidden"><div id="c2"></div></div>`);
    const carousel = document.getElementById("carousel")!;
    Object.defineProperty(carousel, "scrollWidth", { value: 900, configurable: true });
    Object.defineProperty(carousel, "clientWidth", { value: 300, configurable: true });
    expect(isSwipeBlockedTarget(document.getElementById("card"), root)).toBe(true);
    expect(isSwipeBlockedTarget(document.getElementById("c2"), root)).toBe(false);
  });

  it("an overflow-x:auto element with nothing to scroll does not block", () => {
    const root = mount(`<div id="wide" style="overflow-x:auto"><span id="s"></span></div>`);
    expect(isSwipeBlockedTarget(document.getElementById("s"), root)).toBe(false);
  });
});
