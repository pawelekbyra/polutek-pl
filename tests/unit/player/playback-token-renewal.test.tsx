/** @vitest-environment jsdom */

import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MIN_RENEW_DELAY_MS, RENEW_BEFORE_EXPIRY_MS, RENEW_RETRY_MS, renewLeadMs, usePlaybackTokenRenewal } from "@/app/components/player/usePlaybackTokenRenewal";
import type { PlaybackPlan } from "@/lib/modules/playback";

vi.mock("@/lib/logger", () => ({ logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const VIDEO = "c52f0407-b0e8-4b5c-b6d3-a9f152653002";
const T0 = 1_800_000_000_000;

function planExpiringIn(ms: number): PlaybackPlan {
  return {
    videoId: VIDEO,
    status: "READY",
    canPlay: true,
    hasAccess: true,
    access: { allowed: true },
    source: { provider: "SELF_HLS", kind: "self_hls", playbackUrl: `https://v.test/h/x.y/${VIDEO}/v1/master.m3u8`, expiresAt: new Date(Date.now() + ms).toISOString(), isSignedUrl: true },
    player: { autoplayAllowed: false, mutedAutoplay: false, controls: true, poster: "", title: "Test" },
    diagnostics: { warnings: [], sourceConfidence: "HIGH", providerResolutionAllowed: true, providerResolutionAttempted: true },
    tracking: { playbackSessionId: "sess-1", heartbeatIntervalSeconds: 15 },
  } as unknown as PlaybackPlan;
}

describe("playback token renewal", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(T0);
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renewLeadMs: 2 minutes for a normal token, half of what is left for a short one", () => {
    expect(renewLeadMs(30 * 60_000)).toBe(RENEW_BEFORE_EXPIRY_MS);
    expect(renewLeadMs(60_000)).toBe(30_000);
    expect(renewLeadMs(-5)).toBe(0);
  });

  it("keeps a watch longer than the token alive: renews 2 minutes before every 30 minute expiry, with the same session", async () => {
    const urls: string[] = [];
    const fetchMock = vi.fn(async (input: string) => {
      urls.push(input);
      return new Response(JSON.stringify(planExpiringIn(30 * 60_000)), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const setPlan = vi.fn((p: PlaybackPlan) => rerender({ plan: p }));
    const { rerender } = renderHook(
      (props: { plan: PlaybackPlan }) =>
        usePlaybackTokenRenewal({ videoId: VIDEO, plan: props.plan, generationRef: { current: 0 }, setPlan, refresh: vi.fn(async () => undefined) }),
      { initialProps: { plan: planExpiringIn(30 * 60_000) } },
    );

    // Nothing happens before the lead point.
    await act(async () => { await vi.advanceTimersByTimeAsync(30 * 60_000 - RENEW_BEFORE_EXPIRY_MS - 1000); });
    expect(fetchMock).not.toHaveBeenCalled();
    // First renewal, strictly before the token expires.
    await act(async () => { await vi.advanceTimersByTimeAsync(2000); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(urls[0]).toBe(`/api/media-source/${VIDEO}?session=sess-1`);
    // A two hour watch needs 4+ renewals, each one a fresh server-checked plan.
    for (let minute = 0; minute < 120; minute++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    }
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(4);
    expect(setPlan.mock.calls.length).toBe(fetchMock.mock.calls.length);
  });

  const FIVE_MIN = 5 * 60_000;

  it("DP05: with 5 minute tokens a 3 hour watch never meets an expired token, renewals keep one session", async () => {
    const urls: string[] = [];
    let plan = planExpiringIn(FIVE_MIN);
    let minExpiryMargin = Infinity;
    const fetchMock = vi.fn(async (input: string) => {
      urls.push(input);
      return new Response(JSON.stringify(planExpiringIn(FIVE_MIN)), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    const setPlan = vi.fn((p: PlaybackPlan) => { plan = p; rerender({ plan: p }); });
    const { rerender } = renderHook(
      (props: { plan: PlaybackPlan }) =>
        usePlaybackTokenRenewal({ videoId: VIDEO, plan: props.plan, generationRef: { current: 0 }, setPlan, refresh: vi.fn(async () => undefined) }),
      { initialProps: { plan } },
    );

    // Nothing before the lead point (3 minutes), the first renewal right after it.
    await act(async () => { await vi.advanceTimersByTimeAsync(FIVE_MIN - RENEW_BEFORE_EXPIRY_MS - 1000); });
    expect(fetchMock).not.toHaveBeenCalled();
    // Every second of a 3 hour watch: the current token is still valid.
    for (let second = 0; second < 3 * 3600; second++) {
      await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
      minExpiryMargin = Math.min(minExpiryMargin, new Date(plan.source!.expiresAt!).getTime() - Date.now());
    }
    expect(minExpiryMargin).toBeGreaterThan(0);
    // About one renewal per 3 minutes (60 per hour at most would hit the endpoint limit: 20 per hour here).
    expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(55);
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(65);
    expect(new Set(urls)).toEqual(new Set([`/api/media-source/${VIDEO}?session=sess-1`]));
  });

  it("a failed renewal is retried every 10 s while the token is still valid, then stops when it is gone", async () => {
    const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    renderHook(() => usePlaybackTokenRenewal({ videoId: VIDEO, plan: planExpiringIn(FIVE_MIN), generationRef: { current: 0 }, setPlan: vi.fn(), refresh: vi.fn(async () => undefined) }));
    await act(async () => { await vi.advanceTimersByTimeAsync(FIVE_MIN - RENEW_BEFORE_EXPIRY_MS + 1000); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(RENEW_RETRY_MS); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    // Up to the expiry: about RENEW_BEFORE_EXPIRY_MS / RENEW_RETRY_MS attempts in all, never a flood.
    await act(async () => { await vi.advanceTimersByTimeAsync(RENEW_BEFORE_EXPIRY_MS); });
    const afterExpiry = fetchMock.mock.calls.length;
    expect(afterExpiry).toBeGreaterThanOrEqual(10);
    expect(afterExpiry).toBeLessThanOrEqual(14);
    await act(async () => { await vi.advanceTimersByTimeAsync(5 * 60_000); });
    expect(fetchMock.mock.calls.length).toBe(afterExpiry);
  });

  it("a retry that succeeds swaps the plan in and stops retrying", async () => {
    let calls = 0;
    const fetchMock = vi.fn(async () => (++calls === 1 ? new Response("busy", { status: 429 }) : new Response(JSON.stringify(planExpiringIn(FIVE_MIN)), { status: 200 })));
    vi.stubGlobal("fetch", fetchMock);
    const setPlan = vi.fn((p: PlaybackPlan) => rerender({ plan: p }));
    const { rerender } = renderHook(
      (props: { plan: PlaybackPlan }) => usePlaybackTokenRenewal({ videoId: VIDEO, plan: props.plan, generationRef: { current: 0 }, setPlan, refresh: vi.fn(async () => undefined) }),
      { initialProps: { plan: planExpiringIn(FIVE_MIN) } },
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(FIVE_MIN - RENEW_BEFORE_EXPIRY_MS + RENEW_RETRY_MS + 1000); });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(setPlan).toHaveBeenCalledTimes(1);
  });

  it("a pause or a hidden tab longer than the token: the tab becoming visible renews at once", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(planExpiringIn(FIVE_MIN)), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const setPlan = vi.fn();
    // Timers frozen (background tab): simulate by a plan whose renewal point passed while nothing ran.
    renderHook(() => usePlaybackTokenRenewal({ videoId: VIDEO, plan: planExpiringIn(FIVE_MIN), generationRef: { current: 0 }, setPlan, refresh: vi.fn(async () => undefined) }));
    vi.setSystemTime(T0 + 60 * 60_000);
    expect(fetchMock).not.toHaveBeenCalled();
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" });
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a token cut short by the end of a grant does not cause a request storm", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify(planExpiringIn(20_000)), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const setPlan = vi.fn((p: PlaybackPlan) => rerender({ plan: p }));
    const { rerender } = renderHook(
      (props: { plan: PlaybackPlan }) =>
        usePlaybackTokenRenewal({ videoId: VIDEO, plan: props.plan, generationRef: { current: 0 }, setPlan, refresh: vi.fn(async () => undefined) }),
      { initialProps: { plan: planExpiringIn(20_000) } },
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    // The server keeps answering "20 s left" (the grant ends then): at most one request per MIN_RENEW_DELAY_MS.
    expect(fetchMock.mock.calls.length).toBeLessThanOrEqual(Math.ceil(60_000 / MIN_RENEW_DELAY_MS));
    expect(fetchMock.mock.calls.length).toBeGreaterThan(0);
  });

  it("when the server refuses the renewal, the access state is re-checked instead of keeping the stale token", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "PASS_REQUIRED", canPlay: false, videoId: VIDEO, access: { allowed: false } }), { status: 200 })));
    const refresh = vi.fn(async () => undefined);
    const setPlan = vi.fn();
    renderHook(() => usePlaybackTokenRenewal({ videoId: VIDEO, plan: planExpiringIn(60_000), generationRef: { current: 0 }, setPlan, refresh }));
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(setPlan).not.toHaveBeenCalled();
    expect(refresh).toHaveBeenCalled();
  });
});
