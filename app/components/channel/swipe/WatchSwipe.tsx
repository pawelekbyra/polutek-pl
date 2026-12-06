"use client";

import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { PublicVideoDTO } from "@/app/types/video";
import type { Locale } from "@/lib/i18n/routing";
import { cn } from "@/lib/utils";
import { useAppPreload } from "../../preload/AppPreloadProvider";
import { prefetchVideoDescription } from "../../video/useVideoDescription";
import type { SidebarLayout } from "../sidebar-layout-request";
import { isSwipeBlockedTarget } from "./swipe-gesture";
import { buildSwipePlaylist, neighborFor, swipeNeighbors, type SwipeDirection } from "./swipe-playlist";
import { SwipeGhostPage } from "./SwipeGhostPage";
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
  language: Locale;
  /** Open this video the way a pick in the panel does. */
  onNavigate: (video: PublicVideoDTO, direction: SwipeDirection) => void;
};

/** Warm the neighbours' comments and description this long after the open page settled (never at page load). */
const WARM_DELAY_MS = 1200;

const subscribeNothing = () => () => undefined;
const readTouchCapable = () => (navigator.maxTouchPoints ?? 0) > 0 || (window.matchMedia?.("(pointer: coarse)").matches ?? false);

/** Touch hardware; false on the server and during hydration, so the markup matches. */
function useTouchCapable(): boolean {
  return useSyncExternalStore(subscribeNothing, readTouchCapable, () => false);
}

/**
 * The watch page as a "wagon": the whole page (player, title, buttons, description, comments, next videos) moves with the
 * finger and the neighbouring video's page comes in from the side. Behaviour, rules and decisions:
 * docs/architecture/public-shell-and-player.md, "Przesuwanie filmów palcem" (CLAUDE.md §4.13).
 */
export function WatchSwipe({ children, className, currentVideoId, layout, fallbackVideos, signedIn, language, onNavigate }: Props) {
  const preloader = useAppPreload();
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
  const warmTarget = useCallback(
    (direction: SwipeDirection) => {
      if (!neighbors) return;
      void preloader?.warmVideo?.(neighborFor(neighbors, direction).id, { includeComments: true, priority: "intent", input: "touch" });
    },
    [neighbors, preloader],
  );
  const { viewportRef, trackRef, phase, ghostTop, commitNow } = useSwipeGesture({
    enabled: touchCapable && neighbors !== null,
    pageKey: currentVideoId,
    onCommit: commit,
    onCommitStart: warmTarget,
  });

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

  // Neighbours' first page of comments and description are fetched ahead (the home list already carries titles and
  // thumbnails), so the incoming page is never an empty screen. Not on Data Saver, and not for a viewer who cannot swipe.
  const [revision, setRevision] = useState(0);
  const prevId = prev?.id;
  const nextId = next?.id;
  useEffect(() => {
    if (!touchCapable || !prevId || !nextId) return;
    const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (connection?.saveData) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      for (const id of new Set([prevId, nextId])) {
        void preloader?.warmComments?.(id);
        void prefetchVideoDescription(id).then(() => !cancelled && setRevision((r) => r + 1));
      }
    }, WARM_DELAY_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [touchCapable, prevId, nextId, preloader]);

  const ghosts: Array<[SwipeDirection, PublicVideoDTO | undefined, string]> = [["prev", prev, "-100%"], ["next", next, "100%"]];
  return (
    <div
      ref={viewportRef}
      data-swipe-viewport=""
      data-swipe-phase={phase}
      className={cn("overflow-x-clip", className)}
      style={touchCapable && neighbors ? { touchAction: "pan-y pinch-zoom" } : undefined}
    >
      <div ref={trackRef} className="relative">
        {children}
        {touchCapable &&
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
                <SwipeGhostPage video={video} language={language} revision={revision} />
              </div>
            ) : null,
          )}
      </div>
    </div>
  );
}
