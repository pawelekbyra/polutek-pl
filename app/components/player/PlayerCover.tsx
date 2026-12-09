"use client";

import React, { useLayoutEffect, useRef, useState } from "react";
import { preload } from "react-dom";
import { cn } from "@/lib/utils";
import { paintLastFrame } from "./last-frame-handoff";

/**
 * What the player area shows until the video's first real frame plays, instead of a black box
 * (owner's decision 2026-12-08, like the big video sites; docs/architecture/public-shell-and-player.md):
 *
 *  1. the video's FIRST FRAME (`src`, the plan's `coverUrl`: a file of the stream itself, served under the
 *     stream's token, so only a viewer who may play the video ever gets it), else the video's thumbnail
 *     (`fallbackSrc`, the plan's poster) when the version has no first frame yet or it fails to load;
 *  2. underneath, until that image has painted, the last frame of the video the viewer just left
 *     (last-frame-handoff.ts), so a switch never passes through black.
 *
 * Framed exactly like the <video> of the player (full width, 16:9 box centred vertically, `object-fit: contain`,
 * the same letterbox), so the cut from cover to video does not move the picture. `hidden` fades it out (~150 ms)
 * once the first frame plays. Never interactive (`pointer-events: none`), never announced (`aria-hidden`).
 */
export function PlayerCover({
  src,
  fallbackSrc,
  hidden = false,
  priority = false,
  showLastFrame = true,
}: {
  src?: string | null;
  fallbackSrc?: string | null;
  hidden?: boolean;
  /** The main video of the page: the cover is the likely LCP element, so it is fetched first (preload + high priority). */
  priority?: boolean;
  /** Paint the kept last frame of the previous video under the cover image (off for players that never switch). */
  showLastFrame?: boolean;
}) {
  const [failed, setFailed] = useState<readonly string[]>([]);
  const imageSrc = [src, fallbackSrc].find((candidate): candidate is string => Boolean(candidate) && !failed.includes(candidate as string)) ?? null;
  // React hoists this into <head> (also in the server-rendered HTML), so the browser starts the image with the page.
  if (priority && imageSrc) preload(imageSrc, { as: "image", fetchPriority: "high" });

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  useLayoutEffect(() => {
    if (showLastFrame && canvasRef.current) paintLastFrame(canvasRef.current);
  }, [showLastFrame]);
  // An image that failed before hydration never reports onError to React: check it once here.
  useLayoutEffect(() => {
    const img = imageRef.current;
    if (img && imageSrc && img.complete && img.naturalWidth === 0) setFailed((list) => (list.includes(imageSrc) ? list : [...list, imageSrc]));
  }, [imageSrc]);

  return (
    <div className={cn("pp-cover", hidden && "pp-cover--hidden")} aria-hidden="true" data-testid="player-cover" data-cover-state={hidden ? "hidden" : "shown"}>
      {showLastFrame && <canvas ref={canvasRef} className="pp-cover-media" data-testid="player-cover-last-frame" />}
      {imageSrc && (
        // eslint-disable-next-line @next/next/no-img-element -- token-signed stream file, must not go through the image optimizer
        <img
          ref={imageRef}
          key={imageSrc}
          src={imageSrc}
          alt=""
          draggable={false}
          decoding={priority ? "sync" : "async"}
          fetchPriority={priority ? "high" : undefined}
          className="pp-cover-media"
          data-testid="player-cover-image"
          onError={() => setFailed((list) => (list.includes(imageSrc) ? list : [...list, imageSrc]))}
        />
      )}
    </div>
  );
}

/** Image to preload on intent (hover/focus/touch) so a switch shows the new cover at once. */
export function preloadCoverImage(url: string | null | undefined): void {
  if (!url || typeof Image === "undefined") return;
  const img = new Image();
  img.decoding = "async";
  img.src = url;
}
