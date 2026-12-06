/** @vitest-environment jsdom */

import React from "react";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PublicVideoDTO } from "@/app/types/video";

const mocks = vi.hoisted(() => ({ auth: { isLoaded: true, isSignedIn: false, userId: null as string | null } }));

vi.mock("@/lib/auth/react", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("next/image", () => ({ default: (props: { src?: string }) => <div data-testid="real-thumb" data-src={props.src} /> }));
vi.mock("@/app/components/AccessLockOverlay", () => ({
  default: ({ state }: { state: string }) => <div data-testid="lock-overlay" data-state={state} />,
}));
vi.mock("@/app/components/premium-pass/PremiumBadge", () => ({
  PremiumThumbBadge: ({ locked }: { locked: boolean }) => <span data-testid="premium-badge" data-locked={String(locked)} />,
}));
vi.mock("@/app/components/preload/AppPreloadProvider", () => ({ useAppPreload: () => ({ warmVideo: vi.fn(), releaseVideoIntent: vi.fn() }) }));

import { SidebarPlaylist } from "@/app/components/channel/SidebarPlaylist";

const FUTURE = new Date(Date.now() + 3 * 86_400_000).toISOString();

function item(id: string, extra: Record<string, unknown> = {}) {
  return {
    id, slug: id, title: `Title ${id}`, thumbnailUrl: `/${id}.jpg`, tier: "PUBLIC", status: "PUBLISHED", views: 0, publishedAt: null,
    premiereAt: null, creatorId: "creator-1", isLocked: false, ...extra,
  };
}

function layout(viewerState: "ANONYMOUS" | "LOGGED_IN", opts: { premiumLocked: boolean }) {
  const guest = viewerState === "ANONYMOUS";
  return {
    viewerState,
    sections: [
      { id: "s1", type: "FREE", title: "Publiczne", items: [item("pub")] },
      { id: "s2", type: "LOGGED_IN", title: "Dla zalogowanych", items: [item("members", { tier: "LOGGED_IN", isLocked: guest })] },
      { id: "s3", type: "PREMIUM", title: "Premium", items: [item("prem", { tier: "LOGGED_IN", premium: true, isLocked: opts.premiumLocked })] },
      { id: "s4", type: "UPCOMING", title: "Już wkrótce", items: [item("soon", { tier: "LOGGED_IN", premiereAt: FUTURE, isLocked: true })] },
    ],
  };
}

const baseProps = { sortedVideos: [item("pub") as unknown as PublicVideoDTO], t: { views: "views" }, language: "pl" as const, showSupportBox: false };

function tile(title: string) {
  return screen.getByText(title).closest("a")!;
}

describe("SidebarPlaylist sections by access level", () => {
  beforeEach(() => vi.stubGlobal("fetch", vi.fn()));
  afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

  it("guest: the sign-in wall on signed-in, premium and upcoming tiles (no real thumbnail), none on the public one", async () => {
    mocks.auth.isSignedIn = false; mocks.auth.userId = null;
    render(<SidebarPlaylist {...baseProps} selectedVideoId="pub" initialLayout={layout("ANONYMOUS", { premiumLocked: true }) as never} initialLayoutViewerKey="anonymous:out" />);
    await act(async () => {});

    expect(screen.getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Publiczne", "Dla zalogowanych", "Premium", "Już wkrótce"]);
    expect(within(tile("Title pub")).queryByTestId("lock-overlay")).toBeNull();
    expect(within(tile("Title pub")).getByTestId("real-thumb")).toBeTruthy();
    for (const title of ["Title members", "Title prem", "Title soon"]) {
      expect(within(tile(title)).getByTestId("lock-overlay").getAttribute("data-state")).toBe("LOGIN_REQUIRED");
      expect(within(tile(title)).queryByTestId("real-thumb")).toBeNull();
    }
    // The guest's wall is bare: no PREMIUM plate over it.
    expect(within(tile("Title prem")).queryByTestId("premium-badge")).toBeNull();
  });

  it("section header dots: public green, signed-in blue, premium amber, coming soon grey", async () => {
    mocks.auth.isSignedIn = true; mocks.auth.userId = "user_1";
    render(<SidebarPlaylist {...baseProps} initialLayout={layout("LOGGED_IN", { premiumLocked: true }) as never} initialLayoutViewerKey="user_1:in" />);
    await act(async () => {});
    const dots = screen.getAllByRole("heading", { level: 3 }).map((h) => h.previousElementSibling?.getAttribute("data-dot"));
    expect(dots).toEqual(["green", "blue", "amber", "gray"]);
  });

  it("guest: the wall does not depend on which tile is selected", async () => {
    mocks.auth.isSignedIn = false; mocks.auth.userId = null;
    render(<SidebarPlaylist {...baseProps} selectedVideoId="members" initialLayout={layout("ANONYMOUS", { premiumLocked: true }) as never} initialLayoutViewerKey="anonymous:out" />);
    await act(async () => {});
    expect(screen.getAllByTestId("lock-overlay")).toHaveLength(3);
  });

  it("signed in without Premium: real thumbnails, locked premium tile keeps its lock plate, upcoming is COMING_SOON", async () => {
    mocks.auth.isSignedIn = true; mocks.auth.userId = "user_1";
    render(<SidebarPlaylist {...baseProps} initialLayout={layout("LOGGED_IN", { premiumLocked: true }) as never} initialLayoutViewerKey="user_1:in" />);
    await act(async () => {});

    expect(within(tile("Title members")).queryByTestId("lock-overlay")).toBeNull();
    expect(within(tile("Title members")).getByTestId("real-thumb")).toBeTruthy();
    expect(within(tile("Title prem")).queryByTestId("lock-overlay")).toBeNull();
    expect(within(tile("Title prem")).getByTestId("premium-badge").getAttribute("data-locked")).toBe("true");
    expect(within(tile("Title soon")).getByTestId("lock-overlay").getAttribute("data-state")).toBe("COMING_SOON");
  });

  it("signed in with Premium: nothing is locked", async () => {
    mocks.auth.isSignedIn = true; mocks.auth.userId = "user_1";
    render(<SidebarPlaylist {...baseProps} initialLayout={layout("LOGGED_IN", { premiumLocked: false }) as never} initialLayoutViewerKey="user_1:in" />);
    await act(async () => {});
    expect(within(tile("Title prem")).getByTestId("premium-badge").getAttribute("data-locked")).toBe("false");
    expect(screen.getAllByTestId("lock-overlay").map((o) => o.getAttribute("data-state"))).toEqual(["COMING_SOON"]);
  });

  it("no premium videos: no Premium section", async () => {
    mocks.auth.isSignedIn = true; mocks.auth.userId = "user_1";
    const l = layout("LOGGED_IN", { premiumLocked: false });
    l.sections = l.sections.filter((s) => s.type !== "PREMIUM");
    render(<SidebarPlaylist {...baseProps} initialLayout={l as never} initialLayoutViewerKey="user_1:in" />);
    await act(async () => {});
    expect(screen.queryByTestId("sidebar-premium-section")).toBeNull();
  });
});
