import type { PublicVideoDTO } from "@/app/types/video";
import type { PlaylistQueueDto } from "@/lib/modules/playlists/domain/playlist.dto";
import { isUpcomingPremiere } from "@/lib/premiere";
import { getVideoDisplayTitle } from "@/lib/video-title-overrides";
import { getLocalizedHref, type Locale } from "@/lib/i18n/routing";
import type { UpNextVideo } from "../player/PlayerScreens";
import { planQueueSelect } from "../playlists/queue-navigation";
import { isGuestWallTile, isPremiumWallTile } from "./sidebar-guest-wall";
import type { SidebarLayout, SidebarLayoutItem } from "./sidebar-layout-request";

/**
 * The film offered on the player's end screen: the next one of the open playlist, else the one after the open film in
 * the video list as the viewer sees it (public, for signed-in users, Premium), then round to the top. Premieres that
 * have not started are never offered. Null when there is nothing else to watch.
 */
export function pickUpNext(input: {
  layout: SidebarLayout | null | undefined;
  fallback: PublicVideoDTO[];
  selectedId: string;
  now?: Date;
}): SidebarLayoutItem | null {
  const listed = input.layout?.sections
    .filter((section) => section.type === "FREE" || section.type === "LOGGED_IN" || section.type === "PREMIUM")
    .flatMap((section) => section.items);
  const now = input.now ?? new Date();
  const list = (listed?.length ? listed : input.fallback).filter((item) => item.id === input.selectedId || !isUpcomingPremiere(item, now));
  const next = list[(list.findIndex((item) => item.id === input.selectedId) + 1) % (list.length || 1)];
  return next && next.id !== input.selectedId ? next : null;
}

/** `pickUpNext` as the player shows it: title, picture or wall, and what a press does. */
export function buildUpNext(input: {
  layout: SidebarLayout | null | undefined;
  fallback: PublicVideoDTO[];
  selectedId: string;
  queue: PlaylistQueueDto | null;
  signedIn: boolean;
  language: Locale;
  /** Opens a film of the home list in place, any other by address (ChannelHome). */
  open: (video: { videoId: string; slug: string }) => void;
}): UpNextVideo | null {
  const { queue, language } = input;
  const at = queue ? queue.items.findIndex((item) => item.id === input.selectedId) : -1;
  const queued = queue && at >= 0 ? queue.items[at + 1] : undefined;
  if (queue && queued) {
    const known = input.fallback.some((video) => video.id === queued.id);
    const plan = planQueueSelect(queue, at + 1, []);
    return {
      title: getVideoDisplayTitle(queued, language),
      thumbnailUrl: queued.thumbnailUrl,
      wall: null, // The server only puts films this viewer may see into the queue.
      onSelect: () => {
        if (known || !plan) input.open({ videoId: queued.id, slug: queued.slug });
        else window.location.assign(`${getLocalizedHref(language, "home")}?${plan.query}`);
      },
    };
  }
  const next = pickUpNext(input);
  if (!next) return null;
  const premium = (next as { premium?: boolean }).premium === true; // patron zone
  return {
    title: getVideoDisplayTitle(next, language),
    thumbnailUrl: next.thumbnailUrl || null,
    wall: isGuestWallTile(input.signedIn, { tier: next.tier, premium, isUpcoming: false })
      ? "login"
      : isPremiumWallTile(input.signedIn, next) ? "premium" : null,
    onSelect: () => input.open({ videoId: next.id, slug: next.slug }),
  };
}
