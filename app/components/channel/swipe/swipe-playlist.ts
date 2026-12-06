import type { PublicVideoDTO } from "@/app/types/video";
import { isUpcomingPremiere } from "@/lib/premiere";
import type { SidebarLayout, SidebarLayoutItem } from "../sidebar-layout-request";

/**
 * The loop of videos the horizontal swipe walks through (docs/architecture/public-shell-and-player.md,
 * "Przesuwanie filmów palcem"). It is exactly the open part of the "next videos" panel, in the panel's order:
 * the "Publiczne" section, then "Dla zalogowanych", then "Premium" (only what the viewer's pass opens: a locked premium video is
 * skipped like any locked one). Skipped: "Już wkrótce" and announcements (not playable),
 * any video the viewer cannot open (`isLocked`), a scheduled premiere that is not reached yet and, for a guest,
 * anything but a PUBLIC video. The list is the one the panel already loaded: nothing is requested for it.
 */

export type SwipeDirection = "next" | "prev";

type SwipeVideo = Pick<PublicVideoDTO, "id" | "tier" | "premiereAt"> & { status?: string | null; isLocked?: boolean };

function isOpenable(video: SwipeVideo, signedIn: boolean, now: Date): boolean {
  if (video.isLocked) return false;
  // Drafts and unpublished videos are never part of the loop (the lists do not carry them; this is the second guard).
  if (video.status != null && video.status !== "PUBLISHED") return false;
  if (video.tier !== "PUBLIC" && !signedIn) return false;
  return !isUpcomingPremiere(video, now);
}

/** The ordered, de-duplicated loop for this viewer. `layout` wins; without it the plain sorted home list is used. */
export function buildSwipePlaylist<T extends SwipeVideo>(input: {
  layout: SidebarLayout | null;
  fallback: readonly T[];
  signedIn: boolean;
  now?: Date;
}): Array<T | SidebarLayoutItem> {
  const now = input.now ?? new Date();
  const seen = new Set<string>();
  const out: Array<T | SidebarLayoutItem> = [];
  const take = (items: ReadonlyArray<T | SidebarLayoutItem>, signedIn: boolean) => {
    for (const item of items) {
      if (!item?.id || seen.has(item.id) || !isOpenable(item, signedIn, now)) continue;
      seen.add(item.id);
      out.push(item);
    }
  };
  const layout = input.layout;
  if (layout) {
    // A layout built for a guest never makes a signed-in-only video swipeable, whatever its items say.
    const signedIn = layout.viewerState !== "ANONYMOUS";
    for (const type of ["FREE", "LOGGED_IN", "PREMIUM"] as const) {
      for (const section of layout.sections) if (section.type === type) take(section.items, signedIn);
    }
  } else {
    take(input.fallback, input.signedIn);
  }
  return out;
}

export type SwipeNeighbors<T> = { index: number; prev: T; next: T };

/**
 * Previous and next video of the loop (the last one is followed by the first and the first is preceded by the last).
 * Null when the swipe has nowhere to go: fewer than two videos, or the open video is not in the loop (a link to a
 * premiere, a locked or a hidden video).
 */
export function swipeNeighbors<T extends { id: string }>(playlist: readonly T[], currentId: string | undefined): SwipeNeighbors<T> | null {
  if (!currentId || playlist.length < 2) return null;
  const index = playlist.findIndex((item) => item.id === currentId);
  if (index < 0) return null;
  const n = playlist.length;
  return { index, prev: playlist[(index - 1 + n) % n]!, next: playlist[(index + 1) % n]! };
}

export function neighborFor<T>(neighbors: SwipeNeighbors<T>, direction: SwipeDirection): T {
  return direction === "next" ? neighbors.next : neighbors.prev;
}
