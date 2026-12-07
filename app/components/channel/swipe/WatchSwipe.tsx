"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { PublicVideoDTO } from "@/app/types/video";
import { cn } from "@/lib/utils";
import { useAppPreload } from "../../preload/AppPreloadProvider";
import { isPlayablePlaybackPlan } from "../../playback-plan-state";
import { prefetchVideoDescription } from "../../video/useVideoDescription";
import type { SidebarLayout } from "../sidebar-layout-request";
import { neighborMediaAllowed, neighborPrepareAllowed, type NeighborConnection } from "./neighbor-policy";
import { frameFromCanvas, setSwipeHandoff } from "./swipe-handoff";
import { isSwipeBlockedTarget } from "./swipe-gesture";
import { buildSwipePlaylist, neighborFor, swipeNeighbors, type SwipeDirection } from "./swipe-playlist";
import { SwipeGhostPage, type GhostViewer } from "./SwipeGhostPage";
import { useSwipeGesture } from "./useSwipeGesture";

type Props = {
  children: React.ReactNode;
  /** Classes of the full-width clipping element (the page background). */
  className?: string;
  currentVideoId: string | undefined;
  /** The "next videos" panel's layout (it is loaded once by the panel; nothing is requested here). */
  layout: SidebarLayout | null;
  /** The plain sorted home list: used while the layout is not there (or failed). */
  fallbackVideos: readonly PublicVideoDTO[];
  signedIn: boolean;
  /** Who is looking (the ghost's support button says "Tip" or "Get Premium" like the real page). */
  viewer: GhostViewer;
  /** Open this video the way a pick in the panel does. */
  onNavigate: (video: PublicVideoDTO, direction: SwipeDirection) => void;
};

/**
 * The neighbours are prepared this long after the open page's own boot finished (never competing with it), then when the
 * browser is idle: both pages are complete before the finger touches the screen.
 */
/** What PlayerWatermark measures on the real controls (CSS variables on `.mc-controls`). */
const WATERMARK_FIT_VARS = ["--pp-wm-fit-font", "--pp-wm-fit-right"] as const;

const PREPARE_DELAY_MS = 600;
const PREPARE_IDLE_TIMEOUT_MS = 2500;

const subscribeNothing = () => () => undefined;
const readTouchCapable = () => (navigator.maxTouchPoints ?? 0) > 0 || (window.matchMedia?.("(pointer: coarse)").matches ?? false);

const readConnection = (): NeighborConnection | undefined =>
  (navigator as Navigator & { connection?: NeighborConnection }).connection;

/** Touch hardware; false on the server and during hydration, so the markup matches. */
function useTouchCapable(): boolean {
  return useSyncExternalStore(subscribeNothing, readTouchCapable, () => false);
}

/**
 * The watch page as a "wagon": the whole page (player, title, buttons, description, comments, next videos) moves with the
 * finger and the neighbouring video's page comes in from the side. Behaviour, rules and decisions:
 * docs/architecture/public-shell-and-player.md, "Przesuwanie filmów palcem" (CLAUDE.md §4.13).
 */
export function WatchSwipe({ children, className, currentVideoId, layout, fallbackVideos, signedIn, viewer, onNavigate }: Props) {
  const preloader = useAppPreload();
  const bootReady = preloader?.initialReady !== false;
  const touchCapable = useTouchCapable();
  // The caller rebuilds the fallback list on every render; only a change of its videos rebuilds the loop.
  const fallbackKey = fallbackVideos.map((video) => video.id).join(",");
  const playlist = useMemo(
    () => buildSwipePlaylist({ layout, fallback: fallbackVideos, signedIn }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [layout, fallbackKey, signedIn],
  );
  const neighbors = useMemo(() => swipeNeighbors(playlist, currentVideoId), [playlist, currentVideoId]);
  const prev = neighbors?.prev as PublicVideoDTO | undefined;
  const next = neighbors?.next as PublicVideoDTO | undefined;

  const commit = useCallback(
    (direction: SwipeDirection) => {
      if (!neighbors) return;
      onNavigate(neighborFor(neighbors, direction) as PublicVideoDTO, direction);
    },
    [neighbors, onNavigate],
  );

  // Delivery URL of each neighbour's READY plan (set by the preparation below); the ghost's player loads its first frame from it.
  const [planUrls, setPlanUrls] = useState<Record<string, string>>({});
  const viewportRefHolder = React.useRef<HTMLDivElement | null>(null);
  const warmTarget = useCallback(
    (direction: SwipeDirection) => {
      if (!neighbors) return;
      const target = neighborFor(neighbors, direction);
      // The ghost's picture of the neighbour (first frame, else the poster) stands in for black until the real stream shows its first frame.
      const ghost = viewportRefHolder.current?.querySelector(`[data-swipe-ghost="${direction}"]`);
      const poster = ghost?.querySelector<HTMLImageElement>("[data-ghost-poster]");
      const picture = frameFromCanvas(ghost?.querySelector<HTMLCanvasElement>("canvas[data-ghost-frame]")) ?? (poster?.complete && poster.currentSrc ? poster.currentSrc : null);
      if (picture) setSwipeHandoff(target.id, picture);
      // Already prepared: plan and first segment are in the cache, nothing more to start.
      void preloader?.warmVideo?.(target.id, { includeComments: true, priority: planUrls[target.id] ? "neighbor" : "intent", input: "touch" });
    },
    [neighbors, preloader, planUrls],
  );
  const { viewportRef, trackRef, phase, ghostTop, commitNow } = useSwipeGesture({
    enabled: touchCapable && neighbors !== null,
    pageKey: currentVideoId,
    onCommit: commit,
    onCommitStart: warmTarget,
  });
  const setViewportRef = useCallback(
    (node: HTMLDivElement | null) => {
      (viewportRef as React.MutableRefObject<HTMLDivElement | null>).current = node;
      viewportRefHolder.current = node;
    },
    [viewportRef],
  );

  // Keyboard alternative (no visible buttons): Shift+N next video, Shift+P previous video, wrapping around.
  useEffect(() => {
    if (!neighbors) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return;
      if (event.key !== "N" && event.key !== "P") return;
      if (isSwipeBlockedTarget(event.target)) return;
      event.preventDefault();
      commitNow(event.key === "N" ? "next" : "prev");
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [neighbors, commitNow]);

  // The neighbours' pages are made ready AHEAD of the gesture, once the open page has booted and the browser is idle:
  // description and first comments always; the playback plan and the first segment of the stream (GhostPlayer) only on a
  // connection that is known to be unmetered or fast. A plan request creates a playback session row on the server (no
  // event, no view): that is why it is not made on unknown or cellular links, where the plan is fetched on release as
  // before. A locked video for a guest is never a neighbour, and a plan the server refuses has no URL. Nothing at all on
  // Data Saver or a very slow link (the ghost is then drawn on demand, from the list).
  const [revision, setRevision] = useState(0);
  const prevId = prev?.id;
  const nextId = next?.id;
  // The browser's connection report (a stable object; undefined on the server, during hydration and where there is none).
  const connection = useSyncExternalStore(subscribeNothing, readConnection, () => undefined);
  const prepareAllowed = touchCapable && neighborPrepareAllowed(connection);
  const loadMedia = prepareAllowed && neighborMediaAllowed(connection);
  useEffect(() => {
    if (!prepareAllowed || !bootReady || !prevId || !nextId) return;
    let cancelled = false;
    let idle = 0;
    const prepare = () => {
      for (const id of new Set([prevId, nextId])) {
        void Promise.resolve(preloader?.warmVideo?.(id, { includeComments: true, priority: loadMedia ? "neighbor" : "nearby" })).then((plan) => {
          const url = plan?.source?.playbackUrl;
          if (!cancelled && url && plan && isPlayablePlaybackPlan(plan, id)) setPlanUrls((current) => (current[id] === url ? current : { ...current, [id]: url }));
        });
        void prefetchVideoDescription(id).then(() => !cancelled && setRevision((r) => r + 1));
      }
    };
    const timer = window.setTimeout(() => {
      if (typeof window.requestIdleCallback === "function") idle = window.requestIdleCallback(prepare, { timeout: PREPARE_IDLE_TIMEOUT_MS });
      else prepare();
    }, PREPARE_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (idle && typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(idle);
    };
  }, [prepareAllowed, loadMedia, bootReady, prevId, nextId, preloader]);

  // While a gesture is on, each ghost carries a copy of the top bar, so the bar travels with its page (the real bar moves
  // with the old page, see useSwipeGesture). A copy of the live bar: the same logo, buttons, avatar and language.
  useLayoutEffect(() => {
    const holders = viewportRefHolder.current?.querySelectorAll<HTMLElement>("[data-swipe-ghost-nav]");
    if (!holders) return;
    const header = phase === "idle" ? null : document.querySelector<HTMLElement>("header.polutek-watch-nav");
    for (const holder of holders) {
      holder.replaceChildren();
      if (!header) continue;
      const copy = header.cloneNode(true) as HTMLElement;
      copy.removeAttribute("id");
      copy.querySelectorAll("[id]").forEach((el) => el.removeAttribute("id"));
      // Not sticky or stacked inside the ghost, and none of the real bar's drag styles.
      copy.style.cssText = "position:relative;top:auto;z-index:auto";
      holder.appendChild(copy);
    }
  }, [phase, prevId, nextId]);

  // The address over the ghost's picture is sized and placed like the real player's (it fits the control group, which the
  // real player measures): the ghost takes over the measured values, so the address does not jump when the page changes.
  useLayoutEffect(() => {
    const real = document.querySelector<HTMLElement>("[data-player-slot] .mc-controls");
    const ghosts = viewportRefHolder.current?.querySelectorAll<HTMLElement>("[data-swipe-ghost] .mc-controls");
    if (!ghosts) return;
    for (const ghost of ghosts) {
      for (const name of WATERMARK_FIT_VARS) {
        const value = real?.style.getPropertyValue(name);
        if (value) ghost.style.setProperty(name, value);
        else ghost.style.removeProperty(name);
      }
    }
  }, [phase, prevId, nextId, planUrls, revision]);

  // On a constrained connection nothing is drawn at rest (the ghosts would load their posters for nothing).
  const showGhosts = touchCapable && (prepareAllowed || phase !== "idle");
  const ghosts: Array<[SwipeDirection, PublicVideoDTO | undefined, string]> = [["prev", prev, "-100%"], ["next", next, "100%"]];
  return (
    <div
      ref={setViewportRef}
      data-swipe-viewport=""
      data-swipe-phase={phase}
      className={cn("overflow-x-clip", className)}
      style={touchCapable && neighbors ? { touchAction: "pan-y pinch-zoom" } : undefined}
    >
      <div ref={trackRef} className="relative">
        {children}
        {showGhosts &&
          ghosts.map(([direction, video, left]) =>
            video ? (
              <div
                key={direction}
                data-swipe-ghost={direction}
                inert
                aria-hidden="true"
                style={{
                  position: "absolute",
                  top: ghostTop,
                  left,
                  width: "100%",
                  maxHeight: `calc(100% - ${ghostTop}px)`,
                  overflow: "hidden",
                  visibility: phase === "idle" ? "hidden" : "visible",
                }}
              >
                <div data-swipe-ghost-nav="" />
                <SwipeGhostPage video={video} viewer={viewer} playbackUrl={planUrls[video.id] ?? null} loadMedia={loadMedia} connection={connection} revision={revision} />
              </div>
            ) : null,
          )}
      </div>
    </div>
  );
}
