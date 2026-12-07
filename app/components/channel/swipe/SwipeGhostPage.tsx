"use client";

import React, { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { PublicVideoDTO } from "@/app/types/video";
import { Skeleton } from "@/components/ui/skeleton";
import Hero from "../../Hero";
import { useLanguage } from "../../LanguageContext";
import { SafeAvatar } from "../../SafeAvatar";
import { useVideoDescription } from "../../video/useVideoDescription";
import type { CommentView } from "../../comments/types";
import { GhostPlayer } from "./GhostPlayer";
import type { NeighborConnection } from "./neighbor-policy";

type CommentsCache = { pages?: Array<{ comments?: CommentView[]; totalCount?: number }> };

/** The comments key `AppPreloadProvider.warmComments` fills (first page, newest first). */
const commentsKey = (videoId: string) => ["comments", videoId, "newest"] as const;

export type GhostViewer = { id: string | null; hasActivePremiumPass: boolean };

/**
 * A still copy of a neighbouring video's page, shown beside the open page while the finger drags (the "next wagon") and
 * made ready BEFORE the gesture (WatchSwipe prepares it once the open page has settled). The top of the page is the real
 * `Hero` (same layout, title, creator strip, support / like / dislike / share buttons, description panel, chips, fundraising
 * bar) with `ghostPlayer` in place of the player: the poster, the first frame of the stream and the site address (GhostPlayer).
 * Below it, the comments tab bar and the first comments of the warmed cache (a skeleton only until they arrive).
 *
 * It owns no player and talks to nobody: no playback session is opened, no view is counted, no viewer-state request. It is
 * inert and hidden from assistive technology; the real page replaces it once the video switches.
 */
export function SwipeGhostPage({
  video: listed,
  viewer,
  playbackUrl,
  loadMedia,
  connection,
}: {
  video: PublicVideoDTO;
  viewer: GhostViewer;
  playbackUrl: string | null;
  loadMedia: boolean;
  connection?: NeighborConnection;
  /** Bumped by the parent when something it warmed lands, to redraw. */
  revision?: number;
}) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [, setVersion] = useState(0);
  // The list carries no description: it is read from what was prefetched (a request only if it is still missing).
  const video = useVideoDescription(listed);

  useEffect(() => {
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      const key = event.query.queryKey;
      if (key[0] === "comments" && key[1] === listed.id) setVersion((v) => v + 1);
    });
    return unsubscribe;
  }, [queryClient, listed.id]);

  const cached = queryClient.getQueryData<CommentsCache>(commentsKey(video.id));
  const firstPage = cached?.pages?.[0];
  const comments = (firstPage?.comments ?? []).filter((c) => c.text && !c.parentId).slice(0, 3);

  return (
    <div aria-hidden="true" data-testid="swipe-ghost-page" data-video-id={video.id} className="pointer-events-none select-none">
      <div className="mx-auto max-w-[1180px] px-4 pb-8 md:px-6 lg:px-8 lg:pb-10 lg:pt-5">
        <div className="grid grid-cols-12 gap-5 lg:items-start xl:gap-6">
          <div className="col-span-12 flex flex-col lg:col-span-8">
            <Hero
              video={video}
              // The real page asks the server for these; the ghost shows the neutral state (it never asks).
              initialInteraction={{ liked: false, disliked: false }}
              initialIsSubscribed={false}
              initialPremiumPassUserId={viewer.id}
              initialHasActivePremiumPass={viewer.hasActivePremiumPass}
              ghostPlayer={<GhostPlayer video={video} playbackUrl={playbackUrl} loadMedia={loadMedia} connection={connection} />}
            />
            <div className="-mx-4 mt-5 flex border-b border-[var(--cm-line-80)] font-sans md:-mx-6 lg:hidden">
              <span className="relative flex-1 py-3.5 text-center text-[12px] font-bold not-italic uppercase tracking-[0.14em] text-[var(--chan-blue)]">
                {t.comments}
                {typeof firstPage?.totalCount === "number" ? ` (${firstPage.totalCount})` : ""}
                <span aria-hidden="true" className="absolute inset-x-4 -bottom-px h-[2.5px] rounded-full" style={{ background: "var(--chan-blue)" }} />
              </span>
              <span className="relative flex-1 py-3.5 text-center text-[12px] font-bold not-italic uppercase tracking-[0.14em] text-[var(--chan-muted)]">{t.videosTab}</span>
            </div>
            <div className="mt-3 space-y-3 py-3">
              {firstPage
                ? comments.map((comment) => (
                    <div key={comment.id} className="flex gap-3">
                      <SafeAvatar src={comment.author?.imageUrl} alt="" size={32} />
                      <div className="min-w-0">
                        <div className="text-[12px] font-bold text-[var(--chan-ink)]">{comment.author?.displayName}</div>
                        <p className="line-clamp-2 text-[13px] leading-[1.4] text-[var(--chan-body)]">{comment.text}</p>
                      </div>
                    </div>
                  ))
                : [0, 1, 2].map((i) => (
                    <div key={i} className="flex gap-3">
                      <Skeleton className="h-8 w-8 shrink-0 rounded-full" />
                      <div className="flex-1 space-y-1.5">
                        <Skeleton className="h-[12px] w-1/3" />
                        <Skeleton className="h-[12px] w-4/5" />
                      </div>
                    </div>
                  ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
