/** @vitest-environment jsdom */

import React from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicVideoDTO } from "@/app/types/video";

const mocks = vi.hoisted(() => ({
  auth: {
    isLoaded: true,
    isSignedIn: false,
    userId: null as string | null,
  },
}));

vi.mock("@/lib/auth/react", () => ({
  useAuth: () => mocks.auth,
}));

vi.mock("@/lib/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn() },
}));

vi.mock("next/link", () => ({
  default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a>,
}));

vi.mock("next/image", () => ({
  default: (props: { alt?: string }) => <div role="img" aria-label={props.alt ?? ""} />,
}));

// Exposes the lock state and the premiere date each tile was given.
vi.mock("@/app/components/AccessLockOverlay", () => ({
  default: ({ state, premiereAt }: { state: string; premiereAt?: string | null }) => (
    <div data-testid="lock-overlay" data-state={state} data-premiere={premiereAt ?? ""} />
  ),
}));

vi.mock("@/app/components/preload/AppPreloadProvider", () => ({
  useAppPreload: () => ({ warmVideo: vi.fn(), releaseVideoIntent: vi.fn() }),
}));

vi.mock("@/app/components/LanguageContext", () => ({ useLanguage: () => ({ language: "pl", tx: (pl: string) => pl }) }));

import { SidebarPlaylist } from "@/app/components/channel/SidebarPlaylist";

const FUTURE = new Date(Date.now() + 3 * 86_400_000).toISOString();

function item(id: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    slug: id,
    title: `Title ${id}`,
    thumbnailUrl: "",
    tier: "PUBLIC",
    status: "PUBLISHED",
    views: 0,
    publishedAt: null,
    premiereAt: null,
    creatorId: "creator-1",
    isLocked: false,
    ...extra,
  };
}

function layout(viewerState: string) {
  return {
    viewerState,
    sections: [
      { id: "section-free", type: "FREE", title: "Publiczne", items: [item("public-1")] },
      {
        id: "section-upcoming",
        type: "UPCOMING",
        title: "Już wkrótce",
        items: [item("premiere-1", { premiereAt: FUTURE, isLocked: true })],
      },
    ],
  };
}

const baseProps = {
  sortedVideos: [item("public-1") as unknown as PublicVideoDTO],
  t: { views: "views" },
  language: "pl" as const,
  showSupportBox: false,
};

function upcomingLock() {
  const section = screen.getByTestId("sidebar-upcoming-section");
  return within(section).getByTestId("lock-overlay");
}

describe("SidebarPlaylist upcoming premieres", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders the UPCOMING section under the 'Już wkrótce' header", async () => {
    mocks.auth.isSignedIn = true;
    mocks.auth.userId = "user_1";
    render(<SidebarPlaylist {...baseProps} initialLayout={layout("LOGGED_IN") as never} initialLayoutViewerKey="user_1:in" />);
    await act(async () => {});

    const section = screen.getByTestId("sidebar-upcoming-section");
    expect(within(section).getByText("Już wkrótce")).toBeTruthy();
    expect(within(section).getByText("Title premiere-1")).toBeTruthy();
  });

  it("shows signed-in viewers the premiere tile with that video's own date", async () => {
    mocks.auth.isSignedIn = true;
    mocks.auth.userId = "user_1";
    render(<SidebarPlaylist {...baseProps} initialLayout={layout("LOGGED_IN") as never} initialLayoutViewerKey="user_1:in" />);
    await act(async () => {});

    const lock = upcomingLock();
    expect(lock.getAttribute("data-state")).toBe("COMING_SOON");
    expect(lock.getAttribute("data-premiere")).toBe(FUTURE);
  });

  it("shows guests the sign-in lock on an upcoming premiere", async () => {
    mocks.auth.isSignedIn = false;
    mocks.auth.userId = null;
    render(<SidebarPlaylist {...baseProps} initialLayout={layout("ANONYMOUS") as never} initialLayoutViewerKey="anonymous:out" />);
    await act(async () => {});

    expect(upcomingLock().getAttribute("data-state")).toBe("LOGIN_REQUIRED");
  });

  it("locks an upcoming premiere in the error fallback list too", async () => {
    mocks.auth.isSignedIn = true;
    mocks.auth.userId = "user_1";
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) })));
    render(
      <SidebarPlaylist
        {...baseProps}
        sortedVideos={[item("premiere-1", { premiereAt: FUTURE }) as unknown as PublicVideoDTO]}
      />,
    );
    await act(async () => {});

    const lock = screen.getByTestId("lock-overlay");
    expect(lock.getAttribute("data-state")).toBe("COMING_SOON");
  });
});

describe("SidebarPlaylist walls by viewer", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  // What the server sends each viewer for one Premium video and one Premium premiere.
  function premiumLayout(viewerState: string, hasPass: boolean, signedIn: boolean) {
    const wall = signedIn && !hasPass ? { premiumWall: true } : {};
    return {
      viewerState,
      sections: [
        {
          id: "section-premium",
          type: "PREMIUM",
          title: "Premium",
          items: [item("premium-1", { thumbnailUrl: "/real.jpg", tier: "LOGGED_IN", premium: true, isLocked: !hasPass, ...wall })],
        },
        {
          id: "section-upcoming",
          type: "UPCOMING",
          title: "Już wkrótce",
          items: [item("premiere-1", { thumbnailUrl: "/real2.jpg", premiereAt: FUTURE, isLocked: viewerState !== "ADMIN", ...wall })],
        },
      ],
    };
  }

  async function renderAs(viewerState: string, signedIn: boolean, hasPass: boolean) {
    mocks.auth.isSignedIn = signedIn;
    mocks.auth.userId = signedIn ? "user_1" : null;
    vi.stubGlobal("fetch", vi.fn());
    render(
      <SidebarPlaylist
        {...baseProps}
        initialLayout={premiumLayout(viewerState, hasPass, signedIn) as never}
        initialLayoutViewerKey={signedIn ? "user_1:in" : "anonymous:out"}
      />,
    );
    await act(async () => {});
    return {
      locks: screen.queryAllByTestId("lock-overlay").map((el) => el.getAttribute("data-state")),
      padlockWalls: screen.queryAllByTestId("premium-wall").length,
      badges: screen.queryAllByText("PREMIUM").length,
      // the next/image mock renders role="img" with the (empty) alt; the wall has a label
      thumbnails: screen.queryAllByRole("img", { name: "" }).length,
    };
  }

  const wall = { locks: [], padlockWalls: 2, badges: 2, thumbnails: 0 };

  it("guest: the sign-in wall on both, bare, no real thumbnail drawn", async () => {
    expect(await renderAs("ANONYMOUS", false, false)).toEqual({ locks: ["LOGIN_REQUIRED", "LOGIN_REQUIRED"], padlockWalls: 0, badges: 0, thumbnails: 0 });
  });

  it("signed in without Premium: padlock wall and PREMIUM plate on both, no real thumbnail drawn", async () => {
    expect(await renderAs("LOGGED_IN", true, false)).toEqual(wall);
  });

  it("admin without Premium: the same wall (the paywall applies to the owner too)", async () => {
    expect(await renderAs("ADMIN", true, false)).toEqual(wall);
  });

  it("Premium holder: real thumbnails, only the premiere tile on the upcoming video", async () => {
    // "PREMIUM" once: the plate of the released Premium video.
    expect(await renderAs("LOGGED_IN", true, true)).toEqual({ locks: ["COMING_SOON"], padlockWalls: 0, badges: 1, thumbnails: 2 });
  });

  it("asks for the layout again right after a Premium purchase", async () => {
    await renderAs("LOGGED_IN", true, false);
    const fetchMock = vi.fn(async () => ({ ok: true, status: 200, json: async () => premiumLayout("LOGGED_IN", true, true) }));
    vi.stubGlobal("fetch", fetchMock);
    await act(async () => {
      window.dispatchEvent(new CustomEvent("polutek:premium-pass-activated"));
    });
    await act(async () => {});
    expect(fetchMock).toHaveBeenCalled();
    expect(screen.queryAllByTestId("premium-wall")).toHaveLength(0);
    expect(screen.queryAllByTestId("lock-overlay").map((el) => el.getAttribute("data-state"))).toEqual(["COMING_SOON"]);
  });
});
