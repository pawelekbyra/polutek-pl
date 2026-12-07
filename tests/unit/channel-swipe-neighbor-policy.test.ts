import { vi } from "vitest";
import { describe, it, expect, beforeEach } from "vitest";
import { neighborMediaAllowed, neighborPrepareAllowed } from "@/app/components/channel/swipe/neighbor-policy";
import { __resetSwipeHandoffForTests, clearSwipeHandoff, setSwipeHandoff, takeSwipeHandoff } from "@/app/components/channel/swipe/swipe-handoff";

describe("neighbour preparation policy", () => {
  it("prepares the page when nothing is known or the link is fine", () => {
    expect(neighborPrepareAllowed(undefined)).toBe(true);
    expect(neighborPrepareAllowed({ effectiveType: "4g" })).toBe(true);
  });

  it("prepares nothing on Data Saver or a very slow link", () => {
    expect(neighborPrepareAllowed({ saveData: true, effectiveType: "4g", type: "wifi" })).toBe(false);
    for (const effectiveType of ["slow-2g", "2g", "3g"]) expect(neighborPrepareAllowed({ effectiveType })).toBe(false);
  });

  it("downloads the first segment only on Wi-Fi, Ethernet or an uncellular 4g link", () => {
    expect(neighborMediaAllowed({ type: "wifi", effectiveType: "3g" })).toBe(false); // slow wins
    expect(neighborMediaAllowed({ type: "wifi", effectiveType: "4g" })).toBe(true);
    expect(neighborMediaAllowed({ type: "ethernet" })).toBe(true);
    expect(neighborMediaAllowed({ effectiveType: "4g" })).toBe(true);
    expect(neighborMediaAllowed({ type: "cellular", effectiveType: "4g" })).toBe(false);
  });

  it("downloads nothing ahead when the browser cannot say what it is on (iOS) or Data Saver is on", () => {
    expect(neighborMediaAllowed(undefined)).toBe(false);
    expect(neighborMediaAllowed({})).toBe(false);
    expect(neighborMediaAllowed({ saveData: true, type: "wifi", effectiveType: "4g" })).toBe(false);
  });
});

describe("swipe handoff", () => {
  beforeEach(() => __resetSwipeHandoffForTests());

  it("hands the neighbour's picture to the player of exactly that video, until its first frame", () => {
    setSwipeHandoff("b", "data:image/jpeg;base64,xx");
    expect(takeSwipeHandoff("a")).toBeNull();
    expect(takeSwipeHandoff("b")).toBe("data:image/jpeg;base64,xx");
    expect(takeSwipeHandoff("b")).toBe("data:image/jpeg;base64,xx"); // a re-render reads it again
    clearSwipeHandoff("a");
    expect(takeSwipeHandoff("b")).not.toBeNull();
    clearSwipeHandoff("b");
    expect(takeSwipeHandoff("b")).toBeNull();
  });

  it("expires", () => {
    const now = Date.now();
    setSwipeHandoff("b", "x");
    const spy = vi.spyOn(Date, "now").mockReturnValue(now + 6000);
    expect(takeSwipeHandoff("b")).toBeNull();
    spy.mockRestore();
  });
});
