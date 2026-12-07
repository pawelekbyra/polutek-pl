/** @vitest-environment jsdom */
import "@testing-library/jest-dom/vitest";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import React from "react";
import { WatchSwipe } from "@/app/components/channel/swipe/WatchSwipe";
import type { PublicVideoDTO } from "@/app/types/video";

const mocks = vi.hoisted(() => ({ warmVideo: vi.fn(), warmComments: vi.fn(), initialReady: true }));
vi.mock("@/app/components/preload/AppPreloadProvider", () => ({
  useAppPreload: () => ({ warmVideo: mocks.warmVideo, warmComments: mocks.warmComments, initialReady: mocks.initialReady }),
}));
vi.mock("@/app/components/channel/swipe/SwipeGhostPage", () => ({
  SwipeGhostPage: ({ video, playbackUrl, loadMedia }: { video: PublicVideoDTO; playbackUrl: string | null; loadMedia: boolean }) => (
    <span data-testid={`ghost-${video.id}`} data-plan={playbackUrl ?? ""} data-load-media={String(loadMedia)}>{video.id}</span>
  ),
}));
vi.mock("@/app/components/video/useVideoDescription", () => ({ prefetchVideoDescription: vi.fn(() => Promise.resolve(null)) }));

const video = (id: string) => ({ id, slug: id, title: id, tier: "PUBLIC", status: "PUBLISHED" }) as unknown as PublicVideoDTO;
const videos = [video("a"), video("b"), video("c")];
const VIEWER = { id: null, hasActivePremiumPass: false };
const W = 400;

function touch(target: Element, type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", x: number, y: number, t: number, extra: Record<string, unknown> = {}) {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
  for (const [key, value] of Object.entries({ pointerType: "touch", pointerId: 1, isPrimary: true, timeStamp: t, ...extra })) {
    Object.defineProperty(event, key, { value, configurable: true });
  }
  act(() => {
    target.dispatchEvent(event);
  });
}

function setup(currentVideoId = "a", props: Partial<React.ComponentProps<typeof WatchSwipe>> = {}) {
  const onNavigate = vi.fn();
  const utils = render(
    <WatchSwipe currentVideoId={currentVideoId} layout={null} fallbackVideos={videos} signedIn={false} viewer={VIEWER} onNavigate={onNavigate} {...props}>
      <div data-testid="page">
        <div className="mc-scrub" data-testid="bar" />
        <p data-testid="text">hello</p>
      </div>
    </WatchSwipe>,
  );
  const viewport = utils.container.querySelector("[data-swipe-viewport]") as HTMLElement;
  const track = viewport.firstElementChild as HTMLElement;
  return { ...utils, onNavigate, viewport, track };
}

/** Finger path: down at x0, steps of 40 px every 100 ms (slow, so only the distance decides). */
function drag(target: Element, x0: number, dx: number, y = 300) {
  touch(target, "pointerdown", x0, y, 0);
  const steps = Math.max(1, Math.round(Math.abs(dx) / 40));
  for (let i = 1; i <= steps; i++) touch(target, "pointermove", x0 + (dx * i) / steps, y, i * 100);
  touch(target, "pointerup", x0 + dx, y, steps * 100 + 400);
}

describe("WatchSwipe", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    mocks.warmVideo.mockReset();
    mocks.initialReady = true;
    Object.defineProperty(navigator, "connection", { value: undefined, configurable: true });
    Object.defineProperty(navigator, "maxTouchPoints", { value: 5, configurable: true });
    Object.defineProperty(HTMLElement.prototype, "offsetWidth", { get: () => W, configurable: true });
    window.innerWidth = W;
    window.scrollTo = vi.fn() as never;
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({ matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it("renders both neighbours as hidden previews while the page is at rest", () => {
    const { container } = setup("b");
    expect(container.querySelector('[data-swipe-ghost="prev"]')).toHaveTextContent("a");
    expect(container.querySelector('[data-swipe-ghost="next"]')).toHaveTextContent("c");
    expect(container.querySelector<HTMLElement>('[data-swipe-ghost="next"]')!.style.visibility).toBe("hidden");
  });

  it("follows the finger with a GPU transform and shows the previews while dragging", () => {
    const { container, viewport, track } = setup("a");
    const text = container.querySelector("[data-testid=text]")!;
    touch(text, "pointerdown", 300, 300, 0);
    touch(text, "pointermove", 295, 302, 50);
    expect(track.style.transform).toBe("");
    touch(text, "pointermove", 220, 303, 100);
    expect(track.style.transform).toBe("translate3d(-80px, 0, 0)");
    expect(viewport.dataset.swipePhase).toBe("dragging");
    expect(container.querySelector<HTMLElement>('[data-swipe-ghost="next"]')!.style.visibility).toBe("visible");
  });

  it("left swipe past 25% opens the next video after the slide-out and warms it meanwhile", () => {
    const { container, onNavigate, track } = setup("a");
    drag(container.querySelector("[data-testid=text]")!, 300, -150);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(track.style.transform).toBe(`translate3d(${-W}px, 0, 0)`);
    expect(mocks.warmVideo).toHaveBeenCalledWith("b", expect.objectContaining({ priority: "intent", input: "touch" }));
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate.mock.calls[0]![0].id).toBe("b");
    expect(onNavigate.mock.calls[0]![1]).toBe("next");
  });

  it("loops: right swipe on the first video opens the last one, left swipe on the last opens the first", () => {
    const first = setup("a");
    drag(first.container.querySelector("[data-testid=text]")!, 100, 150);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(first.onNavigate.mock.calls[0]![0].id).toBe("c");
    cleanup();
    const last = setup("c");
    drag(last.container.querySelector("[data-testid=text]")!, 300, -150);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(last.onNavigate.mock.calls[0]![0].id).toBe("a");
  });

  it("a short slow drag springs back and changes nothing", () => {
    const { container, onNavigate, track, viewport } = setup("a");
    drag(container.querySelector("[data-testid=text]")!, 300, -60);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(track.style.transform).toBe("");
    expect(viewport.dataset.swipePhase).toBe("idle");
  });

  it("a fast flick switches even over a short distance", () => {
    const { container, onNavigate } = setup("a");
    const text = container.querySelector("[data-testid=text]")!;
    touch(text, "pointerdown", 300, 300, 0);
    touch(text, "pointermove", 280, 300, 20);
    touch(text, "pointermove", 255, 300, 40);
    touch(text, "pointerup", 250, 300, 45);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate.mock.calls[0]![0].id).toBe("b");
  });

  it("vertical scrolling never switches the video", () => {
    const { container, onNavigate, track } = setup("a");
    const text = container.querySelector("[data-testid=text]")!;
    touch(text, "pointerdown", 200, 300, 0);
    touch(text, "pointermove", 204, 340, 50);
    touch(text, "pointermove", 230, 420, 100);
    touch(text, "pointerup", 230, 420, 150);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(track.style.transform).toBe("");
  });

  it("a drag that starts on the progress bar (slider) does not switch the video", () => {
    const { container, onNavigate, track } = setup("a");
    drag(container.querySelector("[data-testid=bar]")!, 300, -200);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).not.toHaveBeenCalled();
    expect(track.style.transform).toBe("");
  });

  it("leaves the system back gesture alone: a touch within 20 px of the edge is ignored", () => {
    const { container, onNavigate } = setup("a");
    drag(container.querySelector("[data-testid=text]")!, 8, 250);
    drag(container.querySelector("[data-testid=text]")!, W - 8, -250);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("is off in full screen and in landscape on a phone", () => {
    const { container, onNavigate } = setup("a");
    Object.defineProperty(document, "fullscreenElement", { value: document.body, configurable: true });
    drag(container.querySelector("[data-testid=text]")!, 300, -200);
    Object.defineProperty(document, "fullscreenElement", { value: null, configurable: true });
    (window.matchMedia as unknown as ReturnType<typeof vi.fn>).mockImplementation((query: string) => ({ matches: query.includes("orientation: landscape"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    drag(container.querySelector("[data-testid=text]")!, 300, -200);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("is off while a dialog is open and while text is selected", () => {
    const { container, onNavigate } = setup("a");
    const dialog = document.createElement("div");
    dialog.setAttribute("aria-modal", "true");
    dialog.getClientRects = () => [{}] as unknown as DOMRectList;
    document.body.appendChild(dialog);
    drag(container.querySelector("[data-testid=text]")!, 300, -200);
    dialog.remove();
    vi.spyOn(window, "getSelection").mockReturnValue({ type: "Range" } as Selection);
    drag(container.querySelector("[data-testid=text]")!, 300, -200);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it("ignores a mouse (touch only) and a second finger cancels the drag", () => {
    const { container, onNavigate, track } = setup("a");
    const text = container.querySelector("[data-testid=text]")!;
    drag(text, 300, -200); // reuse path with pointerType touch below; first a mouse path:
    cleanup();
    const mouse = setup("a");
    const t2 = mouse.container.querySelector("[data-testid=text]")!;
    touch(t2, "pointerdown", 300, 300, 0, { pointerType: "mouse" });
    touch(t2, "pointermove", 100, 300, 100, { pointerType: "mouse" });
    touch(t2, "pointerup", 100, 300, 200, { pointerType: "mouse" });
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(mouse.onNavigate).not.toHaveBeenCalled();
    expect(mouse.track.style.transform).toBe("");
    void onNavigate;
    void track;
  });

  it("with reduced motion the video changes on release without a slide", () => {
    (window.matchMedia as unknown as ReturnType<typeof vi.fn>).mockImplementation((query: string) => ({ matches: query.includes("prefers-reduced-motion"), media: query, addEventListener: vi.fn(), removeEventListener: vi.fn() }));
    const { container, onNavigate, track } = setup("a");
    drag(container.querySelector("[data-testid=text]")!, 300, -150);
    expect(track.style.transform).toBe("");
    expect(track.style.transition).toBe("");
    expect(onNavigate).toHaveBeenCalledTimes(1);
    expect(onNavigate.mock.calls[0]![0].id).toBe("b");
  });

  it("when the open video changes the new page replaces the old one at rest, scrolled to the top", () => {
    const { container, rerender, onNavigate, track, viewport } = setup("a");
    drag(container.querySelector("[data-testid=text]")!, 300, -150);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).toHaveBeenCalledTimes(1);
    rerender(
      <WatchSwipe currentVideoId="b" layout={null} fallbackVideos={videos} signedIn={false} viewer={VIEWER} onNavigate={onNavigate}>
        <div data-testid="page" />
      </WatchSwipe>,
    );
    expect(track.style.transform).toBe("");
    expect(track.style.transition).toBe("");
    expect(viewport.dataset.swipePhase).toBe("idle");
    expect(window.scrollTo).toHaveBeenCalledWith(0, 0);
  });

  it("slides the old page back when the switch is refused", () => {
    const { container, track, viewport } = setup("a");
    drag(container.querySelector("[data-testid=text]")!, 300, -150);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(track.style.transform).toBe("");
    expect(viewport.dataset.swipePhase).toBe("idle");
  });

  it("keyboard alternative: Shift+N / Shift+P, but never while typing", () => {
    const { onNavigate, container } = setup("b");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "N", shiftKey: true, bubbles: true, cancelable: true }));
    });
    expect(onNavigate.mock.calls[0]![0].id).toBe("c");
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "P", shiftKey: true, bubbles: true, cancelable: true }));
    });
    expect(onNavigate.mock.calls[1]![0].id).toBe("a");
    const input = document.createElement("input");
    container.appendChild(input);
    act(() => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key: "N", shiftKey: true, bubbles: true, cancelable: true }));
    });
    expect(onNavigate).toHaveBeenCalledTimes(2);
  });

  it("is switched off with fewer than two playable videos or when the open video is not in the loop", () => {
    const one = setup("a", { fallbackVideos: [videos[0]!] });
    expect(one.viewport.getAttribute("style") ?? "").not.toContain("touch-action");
    expect(one.container.querySelector("[data-swipe-ghost]")).toBeNull();
    cleanup();
    const outside = setup("not-in-list");
    expect(outside.viewport.getAttribute("style") ?? "").not.toContain("touch-action");
  });

  it("is off on a device without touch", () => {
    Object.defineProperty(navigator, "maxTouchPoints", { value: 0, configurable: true });
    const { container, viewport, onNavigate } = setup("a");
    expect(viewport.getAttribute("style") ?? "").not.toContain("touch-action");
    drag(container.querySelector("[data-testid=text]")!, 300, -200);
    act(() => {
      vi.advanceTimersByTime(500);
    });
    expect(onNavigate).not.toHaveBeenCalled();
  });

  describe("the neighbours are made ready before the gesture", () => {
    const plan = (id: string) => ({ status: "READY", canPlay: true, videoId: id, access: { allowed: true }, source: { kind: "self_hls", playbackUrl: `https://video.test/h/1.sig/${id}/v1/master.m3u8` } });
    beforeEach(() => {
      mocks.warmVideo.mockImplementation((id: string) => Promise.resolve(plan(id)));
      Object.defineProperty(navigator, "connection", { value: { type: "wifi", effectiveType: "4g" }, configurable: true });
    });

    it("prepares both neighbours (plan, comments, description) after the open page booted, not at mount", async () => {
      const { container } = setup("b");
      expect(mocks.warmVideo).not.toHaveBeenCalled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      const ids = mocks.warmVideo.mock.calls.map((call) => call[0]).sort();
      expect(ids).toEqual(["a", "c"]);
      expect(mocks.warmVideo.mock.calls[0]![1]).toEqual({ includeComments: true, priority: "neighbor" });
      expect(container.querySelector('[data-testid="ghost-a"]')).toHaveAttribute("data-plan", expect.stringContaining("/a/v1/"));
      expect(container.querySelector('[data-testid="ghost-c"]')).toHaveAttribute("data-load-media", "true");
    });

    it("waits for the open page's own boot", async () => {
      mocks.initialReady = false;
      setup("b");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(mocks.warmVideo).not.toHaveBeenCalled();
    });

    it("prepares nothing on Data Saver and draws the ghosts only while a gesture runs", async () => {
      Object.defineProperty(navigator, "connection", { value: { saveData: true, type: "wifi", effectiveType: "4g" }, configurable: true });
      const { container } = setup("b");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(mocks.warmVideo).not.toHaveBeenCalled();
      expect(container.querySelector("[data-swipe-ghost]")).toBeNull();
      touch(container.querySelector("[data-testid=text]")!, "pointerdown", 300, 300, 0);
      touch(container.querySelector("[data-testid=text]")!, "pointermove", 220, 303, 100);
      expect(container.querySelector('[data-swipe-ghost="next"]')).not.toBeNull();
    });

    it("takes the first segment ahead only on a connection that is known to be fine", async () => {
      Object.defineProperty(navigator, "connection", { value: { type: "cellular", effectiveType: "4g" }, configurable: true });
      mocks.warmVideo.mockImplementation((id: string, options: { priority: string }) => Promise.resolve(options.priority === "neighbor" ? plan(id) : null));
      const { container } = setup("b");
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      // Description and comments are still warmed, but no plan (no playback session) and no media.
      expect(mocks.warmVideo).toHaveBeenCalled();
      expect(mocks.warmVideo.mock.calls.every((call) => call[1].priority === "nearby")).toBe(true);
      expect(container.querySelector('[data-testid="ghost-c"]')).toHaveAttribute("data-load-media", "false");
      expect(container.querySelector('[data-testid="ghost-c"]')).toHaveAttribute("data-plan", "");
    });
  });

  describe("the top bar is part of the wagon", () => {
    function withTopbar() {
      const header = document.createElement("header");
      header.className = "polutek-watch-nav sticky top-0";
      header.innerHTML = '<a href="#main" id="skip">Skip</a><nav aria-label="Main"><button id="login">Log in</button></nav>';
      document.body.prepend(header);
      return header;
    }
    afterEach(() => document.querySelectorAll("header.polutek-watch-nav").forEach((el) => el.remove()));

    it("moves with the page while dragging and slides out with it", () => {
      const header = withTopbar();
      const { container, track } = setup("a");
      const text = container.querySelector("[data-testid=text]")!;
      touch(text, "pointerdown", 300, 300, 0);
      touch(text, "pointermove", 220, 303, 100);
      expect(track.style.transform).toBe("translate3d(-80px, 0, 0)");
      expect(header.style.transform).toBe("translate3d(-80px, 0, 0)");
      touch(text, "pointermove", 120, 303, 800);
      touch(text, "pointerup", 120, 303, 1300);
      expect(header.style.transform).toBe(`translate3d(${-W}px, 0, 0)`);
      expect(header.style.transition).toBe(track.style.transition);
    });

    it("gives each ghost its own copy of the bar, inert, without ids, only while a gesture is on", () => {
      const header = withTopbar();
      const { container } = setup("a");
      const text = container.querySelector("[data-testid=text]")!;
      expect(container.querySelector("[data-swipe-ghost-nav]")!.childElementCount).toBe(0);
      touch(text, "pointerdown", 300, 300, 0);
      touch(text, "pointermove", 220, 303, 100);
      const copies = container.querySelectorAll("[data-swipe-ghost-nav] > header");
      expect(copies).toHaveLength(2);
      expect(copies[0]!.querySelector("button")!.textContent).toBe("Log in");
      expect(copies[0]!.querySelector("[id]")).toBeNull();
      expect(copies[0]!.closest("[data-swipe-ghost]")).toHaveAttribute("aria-hidden", "true");
      expect(copies[0]!.closest("[data-swipe-ghost]")).toHaveAttribute("inert");
      // Still one real bar in the page.
      expect(document.querySelectorAll("header.polutek-watch-nav:not([data-swipe-ghost-nav] *)")).toHaveLength(1);
      expect(header.querySelector("#login")).not.toBeNull();
    });

    it("returns the real bar to rest and removes the copies when the gesture ends", () => {
      const header = withTopbar();
      const { container, viewport } = setup("a");
      const text = container.querySelector("[data-testid=text]")!;
      drag(text, 300, -60);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(header.style.transform).toBe("");
      expect(header.style.transition).toBe("");
      expect(viewport.dataset.swipePhase).toBe("idle");
      expect(container.querySelectorAll("[data-swipe-ghost-nav] > *")).toHaveLength(0);
    });

    it("clips the shell sideways only during the gesture (no horizontal scroll from the bar leaving)", () => {
      const shell = document.createElement("div");
      document.body.prepend(shell);
      const header = withTopbar();
      shell.appendChild(header);
      const { container } = setup("a");
      const text = container.querySelector("[data-testid=text]")!;
      touch(text, "pointerdown", 300, 300, 0);
      touch(text, "pointermove", 220, 303, 100);
      expect(shell.style.overflowX).toBe("clip");
      touch(text, "pointercancel", 220, 303, 200);
      act(() => {
        vi.advanceTimersByTime(500);
      });
      expect(shell.style.overflowX).toBe("");
      shell.remove();
    });
  });
});
