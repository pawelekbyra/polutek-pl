import { describe, expect, it } from "vitest";
import { buildSwipePlaylist, neighborFor, swipeNeighbors } from "@/app/components/channel/swipe/swipe-playlist";
import type { SidebarLayout, SidebarLayoutItem, SidebarLayoutSection } from "@/app/components/channel/sidebar-layout-request";

const NOW = new Date("2026-12-06T12:00:00Z");

const item = (id: string, extra: Partial<SidebarLayoutItem> = {}) =>
  ({ id, slug: id, title: id, tier: "PUBLIC", status: "PUBLISHED", ...extra }) as unknown as SidebarLayoutItem;

const section = (type: SidebarLayoutSection["type"], items: SidebarLayoutItem[]): SidebarLayoutSection => ({ id: type, type, title: type, items });

const layout = (viewerState: SidebarLayout["viewerState"], sections: SidebarLayoutSection[]): SidebarLayout => ({ viewerState, sections });

const ids = (list: Array<{ id: string }>) => list.map((v) => v.id);

describe("buildSwipePlaylist", () => {
  it("keeps the panel's order: Publiczne, then Dla zalogowanych", () => {
    const l = layout("LOGGED_IN", [
      section("LOGGED_IN", [item("c", { tier: "LOGGED_IN" }), item("d", { tier: "LOGGED_IN" })]),
      section("FREE", [item("a"), item("b")]),
    ]);
    expect(ids(buildSwipePlaylist({ layout: l, fallback: [], signedIn: true, now: NOW }))).toEqual(["a", "b", "c", "d"]);
  });

  it("walks Publiczne, Dla zalogowanych, then Premium, and only opens a premium video the viewer's pass allows", () => {
    const sections = [
      section("PREMIUM", [item("p-open", { tier: "LOGGED_IN", premium: true } as never), item("p-locked", { tier: "LOGGED_IN", isLocked: true, premium: true } as never)]),
      section("LOGGED_IN", [item("m", { tier: "LOGGED_IN" })]),
      section("FREE", [item("a")]),
    ];
    expect(ids(buildSwipePlaylist({ layout: layout("LOGGED_IN", sections), fallback: [], signedIn: true, now: NOW }))).toEqual(["a", "m", "p-open"]);
    const guest = [section("FREE", [item("a")]), section("PREMIUM", [item("p", { isLocked: true, premium: true } as never)])];
    expect(ids(buildSwipePlaylist({ layout: layout("ANONYMOUS", guest), fallback: [], signedIn: false, now: NOW }))).toEqual(["a"]);
  });

  it("skips coming-soon, announcements, locked videos and premieres that are not reached yet", () => {
    const l = layout("LOGGED_IN", [
      section("FREE", [item("a"), item("locked", { isLocked: true }), item("soon", { premiereAt: "2026-12-07T00:00:00Z" } as never), item("past", { premiereAt: "2026-12-01T00:00:00Z" } as never)]),
      section("UPCOMING", [item("up")]),
      section("ANNOUNCEMENT", [item("ann")]),
    ]);
    expect(ids(buildSwipePlaylist({ layout: l, fallback: [], signedIn: true, now: NOW }))).toEqual(["a", "past"]);
  });

  it("drops anything that is not published and any repeated video", () => {
    const l = layout("ANONYMOUS", [section("FREE", [item("a"), item("draft", { status: "DRAFT" } as never), item("a")])]);
    expect(ids(buildSwipePlaylist({ layout: l, fallback: [], signedIn: false, now: NOW }))).toEqual(["a"]);
  });

  it("never lets a guest's layout expose signed-in-only videos, even when they are not marked locked", () => {
    const l = layout("ANONYMOUS", [section("FREE", [item("a")]), section("LOGGED_IN", [item("m", { tier: "LOGGED_IN" })])]);
    expect(ids(buildSwipePlaylist({ layout: l, fallback: [], signedIn: false, now: NOW }))).toEqual(["a"]);
    // The same list for a signed-in viewer's layout keeps it.
    const signedIn = layout("LOGGED_IN", l.sections);
    expect(ids(buildSwipePlaylist({ layout: signedIn, fallback: [], signedIn: true, now: NOW }))).toEqual(["a", "m"]);
  });

  it("falls back to the plain sorted list (guest: public videos only) while the layout is missing", () => {
    const fallback = [item("a"), item("m", { tier: "LOGGED_IN" }), item("b")];
    expect(ids(buildSwipePlaylist({ layout: null, fallback, signedIn: false, now: NOW }))).toEqual(["a", "b"]);
    expect(ids(buildSwipePlaylist({ layout: null, fallback, signedIn: true, now: NOW }))).toEqual(["a", "m", "b"]);
  });
});

describe("swipeNeighbors (infinite loop)", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("returns the previous and next video", () => {
    const n = swipeNeighbors(list, "b")!;
    expect([n.prev.id, n.next.id, n.index]).toEqual(["a", "c", 1]);
  });

  it("wraps: after the last comes the first, before the first comes the last", () => {
    const last = swipeNeighbors(list, "c")!;
    expect(neighborFor(last, "next").id).toBe("a");
    const first = swipeNeighbors(list, "a")!;
    expect(neighborFor(first, "prev").id).toBe("c");
  });

  it("with two videos both directions lead to the other one", () => {
    const n = swipeNeighbors(list.slice(0, 2), "a")!;
    expect([n.prev.id, n.next.id]).toEqual(["b", "b"]);
  });

  it("has nowhere to go with one video, or when the open video is not in the loop", () => {
    expect(swipeNeighbors([{ id: "a" }], "a")).toBeNull();
    expect(swipeNeighbors([], "a")).toBeNull();
    expect(swipeNeighbors(list, "premiere")).toBeNull();
    expect(swipeNeighbors(list, undefined)).toBeNull();
  });
});
