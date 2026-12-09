"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { captureLastFrame, clearLastFrame } from "./last-frame-handoff";
import { endLoaderWait } from "./loader-epoch";

/**
 * The player's start-up picture (PlayerCover.tsx) for VideoPlayer: which cover to show, and the last frame kept when
 * the player goes away or reloads (docs/architecture/public-shell-and-player.md, "Okładka i ostatnia klatka").
 *
 *  - The cover URLs are kept per stream like the stream URL: a renewed token must not reload the image.
 *  - Unmount (another video, the access check runs again): the frame on screen is kept for the next view. A layout
 *    cleanup runs before the children (Vidstack, hls.js) tear the <video> down, so the frame is still there.
 *  - `keepFrameForReload()` before an error reload: the new <video> is covered by the LAST frame (the stream resumes
 *    where it was), not by the first one.
 *  - The first frame on screen ends the start-up wait of this video and drops the kept frame.
 */
export function useStartCover({
  videoId,
  streamKey,
  coverUrl,
  posterUrl,
  hasRenderedFrame,
}: {
  videoId: string;
  streamKey: string | null;
  coverUrl: string | null;
  posterUrl: string | null;
  hasRenderedFrame: boolean;
}) {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState({ key: streamKey, cover: coverUrl, poster: posterUrl });
  if (mounted.key !== streamKey) setMounted({ key: streamKey, cover: coverUrl, poster: posterUrl });
  // The stream whose reload shows the kept last frame instead of the first-frame cover.
  const [reloadFromLastFrame, setReloadFromLastFrame] = useState<string | null>(null);

  const renderedRef = useRef(false);
  useLayoutEffect(() => {
    renderedRef.current = hasRenderedFrame;
  }, [hasRenderedFrame]);

  const videoElement = () => wrapperRef.current?.querySelector("video");
  useLayoutEffect(() => {
    const wrapper = wrapperRef;
    const rendered = renderedRef;
    return () => {
      if (rendered.current) captureLastFrame(wrapper.current?.querySelector("video"));
    };
  }, []);

  useEffect(() => {
    if (!hasRenderedFrame) return;
    endLoaderWait(videoId);
    clearLastFrame();
  }, [hasRenderedFrame, videoId]);

  const keepFrameForReload = useCallback(() => {
    const kept = renderedRef.current && captureLastFrame(videoElement());
    setReloadFromLastFrame(kept ? streamKey : null);
    return kept;
  }, [streamKey]);

  const fromLastFrame = reloadFromLastFrame !== null && reloadFromLastFrame === streamKey;
  return {
    wrapperRef,
    coverSrc: fromLastFrame ? null : mounted.cover,
    coverFallbackSrc: fromLastFrame ? null : mounted.poster,
    keepFrameForReload,
  };
}
