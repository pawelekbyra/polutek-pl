"use client";

import React, { useEffect, useState } from "react";
import Image from "next/image";
import { useQueryClient } from "@tanstack/react-query";
import type { PublicVideoDTO } from "@/app/types/video";
import type { Locale } from "@/lib/i18n/routing";
import { intlLocale } from "@/lib/i18n/ui";
import { countedNoun } from "@/lib/i18n/plurals";
import { useOptionalTx } from "@/lib/i18n/language-context";
import { getVideoDisplayTitle } from "@/lib/video-title-overrides";
import { Skeleton } from "@/components/ui/skeleton";
import { SafeAvatar } from "../../SafeAvatar";
import { peekVideoDescription } from "../../video/useVideoDescription";
import type { CommentView } from "../../comments/types";

type CommentsCache = { pages?: Array<{ comments?: CommentView[]; totalCount?: number }> };

/** The comments key `AppPreloadProvider.warmComments` fills (first page, newest first). */
const commentsKey = (videoId: string) => ["comments", videoId, "newest"] as const;

/**
 * A still picture of a neighbouring video's page, shown beside the open page while the finger drags (the "next wagon").
 * It is made of what was warmed ahead of time (list item, description, first page of comments); whatever is not there
 * yet is a skeleton, never an empty screen. It has no player (nothing plays, no view is counted, no playback session
 * is opened) and it is inert and hidden from assistive technology: the real page replaces it once the video switches.
 */
export function SwipeGhostPage({ video, language }: { video: PublicVideoDTO; language: Locale; /** Bumped by the parent when a description lands, to redraw. */ revision?: number }) {
  const tx = useOptionalTx(language);
  const queryClient = useQueryClient();
  const [, setVersion] = useState(0);

  useEffect(() => {
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      const key = event.query.queryKey;
      if (key[0] === "comments" && key[1] === video.id) setVersion((v) => v + 1);
    });
    return unsubscribe;
  }, [queryClient, video.id]);

  const title = getVideoDisplayTitle(video, language);
  const loadedDescription = peekVideoDescription(video.id);
  const description = video.description !== undefined
    ? video.description
    : language !== "pl" && loadedDescription?.descriptionEn ? loadedDescription.descriptionEn : loadedDescription?.description;
  const cached = queryClient.getQueryData<CommentsCache>(commentsKey(video.id));
  const firstPage = cached?.pages?.[0];
  const comments = (firstPage?.comments ?? []).filter((c) => c.text && !c.parentId).slice(0, 3);
  const views = video.views ?? 0;

  return (
    <div aria-hidden="true" data-testid="swipe-ghost-page" data-video-id={video.id} className="pointer-events-none select-none">
      <div className="mx-auto max-w-[1180px] px-4 pb-8 md:px-6 lg:px-8 lg:pt-5">
        <div className="grid grid-cols-12 gap-5">
          <div className="col-span-12 flex flex-col lg:col-span-8">
            <div className="relative -mx-4 mb-3 aspect-video overflow-hidden bg-black md:-mx-6 md:mb-4 lg:mx-0 lg:rounded-[22px]">
              {video.thumbnailUrl ? (
                <Image src={video.thumbnailUrl} alt="" fill loading="eager" sizes="(min-width: 1024px) 760px, 100vw" className="object-cover" />
              ) : null}
              {video.duration ? (
                <span className="absolute bottom-2 right-2 rounded-[4px] bg-black/80 px-1.5 py-0.5 font-mono text-[11px] font-bold text-white">{video.duration}</span>
              ) : null}
            </div>
            <h2 className="mb-2 font-brand text-[22px] font-bold uppercase leading-[1.16] tracking-[0.005em] text-[var(--chan-ink)] md:text-[30px]">{title}</h2>
            <div className="mb-3 flex items-center gap-[13px]">
              <SafeAvatar src={video.creator?.imageUrl} alt="" size={46} className="bg-[var(--chan-avatar-gradient)]" />
              <div className="min-w-0">
                <div className="truncate font-brand text-[15px] font-bold leading-[1.2] text-[var(--chan-ink)]">{video.creator?.name}</div>
                <div className="text-[12.5px] font-medium text-[var(--chan-muted)]">
                  {views.toLocaleString(intlLocale(language))} {countedNoun(language, "views", views)}
                </div>
              </div>
            </div>
            <div className="rounded-[18px] border border-[var(--cm-line-80)] px-4 py-[9px] md:px-5">
              {description === undefined ? (
                <div className="space-y-1.5 py-1">
                  <Skeleton className="h-[12px] w-full" />
                  <Skeleton className="h-[12px] w-4/5" />
                </div>
              ) : (
                <p className="line-clamp-3 whitespace-pre-wrap text-[12px] leading-[1.5] text-[var(--chan-body)]">{description}</p>
              )}
            </div>
            <div className="-mx-4 mt-5 border-b border-[var(--cm-line-80)] py-3.5 text-center text-[12px] font-bold uppercase tracking-[0.14em] text-[var(--chan-blue)] md:-mx-6 lg:hidden">
              {tx("Komentarze", "Comments")}
              {typeof firstPage?.totalCount === "number" ? ` (${firstPage.totalCount})` : ""}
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
