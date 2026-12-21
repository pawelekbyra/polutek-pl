/** @vitest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PublicVideoDTO } from "@/app/types/video";

const mocks = vi.hoisted(() => ({ auth: { isLoaded: true, isSignedIn: true, userId: "user_1" as string | null } }));

vi.mock("@/lib/auth/react", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn() } }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("next/image", () => ({ default: () => <div /> }));
vi.mock("@/app/components/AccessLockOverlay", () => ({ default: () => <div /> }));
vi.mock("@/app/components/premium-pass/PremiumBadge", () => ({ PremiumThumbBadge: () => <span /> }));
vi.mock("@/app/components/preload/AppPreloadProvider", () => ({ useAppPreload: () => ({ warmVideo: vi.fn(), releaseVideoIntent: vi.fn() }) }));

import { SidebarPlaylist } from "@/app/components/channel/SidebarPlaylist";

const layout = {
  viewerState: "LOGGED_IN",
  sections: [
    {
      id: "s1",
      type: "FREE",
      title: "Publiczne",
      items: [
        { id: "pub", slug: "pub", title: "T", thumbnailUrl: "/a.jpg", tier: "PUBLIC", status: "PUBLISHED", views: 0, publishedAt: null, premiereAt: null, creatorId: "c", isLocked: false },
      ],
    },
  ],
};

const baseProps = {
  sortedVideos: [] as PublicVideoDTO[],
  t: { views: "views" },
  language: "pl" as const,
  initialLayout: layout as never,
  initialLayoutViewerKey: "user_1:in",
};

afterEach(cleanup);

describe("SidebarPlaylist tip gate", () => {
  it("is hidden when no tip handler is given (tips off or no Premium)", () => {
    render(<SidebarPlaylist {...baseProps} />);
    expect(screen.queryByTestId("sidebar-tip-gate")).toBeNull();
    expect(screen.queryByText("BRAMKA NAPIWKOWA", { exact: false })).toBeNull();
  });

  it("is the last section, with a plain button, the legal line and no checkbox", () => {
    render(<SidebarPlaylist {...baseProps} onTipStart={vi.fn()} />);
    const gate = screen.getByTestId("sidebar-tip-gate");
    expect(gate.textContent).toContain("Bramka napiwkowa");
    expect(screen.getByRole("button", { name: "Wyślij napiwek" })).toBeTruthy();
    expect(gate.querySelector('input[type="checkbox"], [role="checkbox"]')).toBeNull();
    expect(gate.textContent).toContain("Wysyłając napiwek akceptujesz");
    expect(gate.querySelector('a[href*="regulamin"], a[href*="terms"]')).not.toBeNull();
    expect(gate.parentElement?.lastElementChild).toBe(gate);
    expect((screen.getByTestId("sidebar-tip-amount") as HTMLInputElement).value).toBe("10");
  });

  it("with tips off, a click shows a calm note and starts nothing", () => {
    const onTipStart = vi.fn();
    render(<SidebarPlaylist {...baseProps} onTipStart={onTipStart} tipsOff />);
    expect(screen.getByTestId("sidebar-tip-gate")).toBeTruthy();
    fireEvent.click(screen.getByTestId("sidebar-tip-submit"));
    const note = screen.getByTestId("sidebar-tip-soon");
    expect(note.textContent).toBe("Napiwki ruszą wraz ze startem sprzedaży.");
    expect(note.getAttribute("role")).toBe("status");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(onTipStart).not.toHaveBeenCalled();
  });

  it("starts the tip with the typed amount and currency", () => {
    const onTipStart = vi.fn();
    render(<SidebarPlaylist {...baseProps} onTipStart={onTipStart} />);
    fireEvent.change(screen.getByTestId("sidebar-tip-amount"), { target: { value: "25,5" } });
    fireEvent.click(screen.getByTestId("sidebar-tip-submit"));
    expect(onTipStart).toHaveBeenCalledWith(25.5, "PLN");
  });

  it("shows a short inline error, without a printed minimum, for an invalid amount", () => {
    const onTipStart = vi.fn();
    render(<SidebarPlaylist {...baseProps} onTipStart={onTipStart} />);
    for (const bad of ["", "abc", "1"]) {
      fireEvent.change(screen.getByTestId("sidebar-tip-amount"), { target: { value: bad } });
      fireEvent.click(screen.getByTestId("sidebar-tip-submit"));
      const alert = screen.getByRole("alert");
      expect(alert.textContent).not.toMatch(/\d/);
    }
    expect(onTipStart).not.toHaveBeenCalled();
  });
});
