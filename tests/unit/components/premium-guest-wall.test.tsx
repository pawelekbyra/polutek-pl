/** @vitest-environment jsdom */

import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ userId: null as string | null }));

vi.mock("@/lib/auth/react", () => ({ useAuth: () => ({ isLoaded: true, isSignedIn: Boolean(mocks.userId), userId: mocks.userId, sessionId: null }) }));
vi.mock("@/app/components/AccessLockOverlay", () => ({
  default: ({ state, variant }: { state: string; variant: string }) => <div data-testid="lock-overlay" data-state={state} data-variant={variant} />,
}));
vi.mock("@/app/components/premium-pass", () => ({
  PremiumPassOverlay: () => <div data-testid="premium-card" />,
  PremiumPassPlaying: () => null,
  readPassView: () => null,
}));

import { PlaybackPlanStateOverlay } from "@/app/components/PremiumWrapper";

const passView = (signedIn: boolean) => ({ offer: { signedIn } as never, poster: null, title: "Film" });

describe("PASS_REQUIRED gate in the player", () => {
  afterEach(() => { cleanup(); mocks.userId = null; });

  it("guest: the sign-in wall (same as a signed-in-only video), never the Premium offer card", () => {
    render(<PlaybackPlanStateOverlay state="PASS_REQUIRED" variant="default" passView={passView(false)} />);
    expect(screen.getByTestId("lock-overlay").getAttribute("data-state")).toBe("LOGIN_REQUIRED");
    expect(screen.queryByTestId("premium-card")).toBeNull();
  });

  it("guest on a thumbnail variant: the wall too", () => {
    render(<PlaybackPlanStateOverlay state="PASS_REQUIRED" variant="thumbnailCompact" passView={passView(false)} />);
    expect(screen.getByTestId("lock-overlay").getAttribute("data-variant")).toBe("thumbnailCompact");
  });

  it("signed in without Premium: the Premium offer card", () => {
    mocks.userId = "user_1";
    render(<PlaybackPlanStateOverlay state="PASS_REQUIRED" variant="default" passView={passView(true)} />);
    expect(screen.getByTestId("premium-card")).toBeTruthy();
    expect(screen.queryByTestId("lock-overlay")).toBeNull();
  });

  it("a stale guest session on the client does not show the card either (server says guest)", () => {
    mocks.userId = "user_1";
    render(<PlaybackPlanStateOverlay state="PASS_REQUIRED" variant="default" passView={passView(false)} />);
    expect(screen.getByTestId("lock-overlay")).toBeTruthy();
  });

  it("signed in with Premium never gets this state (the player plays): LOGIN_REQUIRED still shows the wall", () => {
    render(<PlaybackPlanStateOverlay state="LOGIN_REQUIRED" variant="default" />);
    expect(screen.getByTestId("lock-overlay").getAttribute("data-state")).toBe("LOGIN_REQUIRED");
  });
});
