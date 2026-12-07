"use client";

import React, { useEffect, useRef, useState } from "react";
import Image from "next/image";
import type { PublicVideoDTO } from "@/app/types/video";
import { buildSelfHlsConfig, loadHlsLibrary } from "../../player/self-hls";
import { PLAYER_WATERMARK_TEXT } from "@/lib/brand";
import { NEIGHBOR_MAX_BUFFER_SECONDS, type NeighborConnection } from "./neighbor-policy";

/** Where the tiny seek that makes the browser decode the first picture goes (inside the first frame interval for any usual frame rate). */
const FIRST_FRAME_SEEK_SECONDS = 0.02;

/**
 * The player slot of a neighbouring page (the "ghost"): what the real player shows at rest with its controls hidden.
 * Layers, bottom to top: the poster (the same optimised thumbnail the page uses), the video's FIRST FRAME, the site
 * address over the bottom edge.
 *
 * The first frame comes from a real hls.js instance on a paused, muted, silent `<video>`: it loads the master playlist,
 * the media playlist and the first segment (same start rung and player-size cap as the real player), the frame is
 * drawn onto a canvas (a hidden `<video>` is not reliably painted by the browser, a canvas is) and the instance is
 * destroyed at once (no stream, decoder or buffer is kept for the neighbour). Nothing plays, nothing is sent to our API (the plan it was handed was issued for this viewer by
 * `/api/media-source`, a locked or premiere video has none and shows the poster only), no session event and no view is
 * counted. Delivery responses are cacheable and the real player asks for exactly the same URLs, so after the swipe it is
 * answered from the browser cache.
 */
export function GhostPlayer({
  video,
  playbackUrl,
  loadMedia,
  connection,
}: {
  video: Pick<PublicVideoDTO, "id" | "thumbnailUrl" | "duration">;
  /** Delivery URL of the neighbour's READY plan, when it is known. */
  playbackUrl: string | null;
  /** The connection allows downloading the first segment ahead (neighbor-policy.ts). */
  loadMedia: boolean;
  connection?: NeighborConnection;
}) {
  const mediaRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [frameReady, setFrameReady] = useState(false);

  useEffect(() => {
    const media = mediaRef.current;
    if (!loadMedia || !playbackUrl || !media) return;
    let cancelled = false;
    let destroy: (() => void) | null = null;
    // The first decoded frame onto the canvas; then the stream is released.
    const takeFrame = () => {
      const canvas = canvasRef.current;
      if (cancelled || !canvas || media.readyState < 2 || !media.videoWidth || !media.videoHeight) return;
      const width = Math.min(media.videoWidth, 960);
      canvas.width = width;
      canvas.height = Math.round((width * media.videoHeight) / media.videoWidth);
      try {
        canvas.getContext("2d")?.drawImage(media, 0, 0, canvas.width, canvas.height);
      } catch {
        return; // a tainted or unreadable frame: the poster stays
      }
      canvas.dataset.drawn = "true";
      setFrameReady(true);
      media.removeEventListener("seeked", takeFrame);
      destroy?.();
      destroy = null;
      media.removeAttribute("src");
    };
    // Data is there ("loadeddata") but a paused, unseen element has not necessarily decoded its picture yet: a tiny seek
    // forces the decoder to produce the frame, and "seeked" is when it can be read.
    const onLoadedData = () => {
      media.removeEventListener("loadeddata", onLoadedData);
      media.addEventListener("seeked", takeFrame);
      media.currentTime = FIRST_FRAME_SEEK_SECONDS;
    };
    media.addEventListener("loadeddata", onLoadedData);
    void loadHlsLibrary()
      .then((mod) => {
        const Hls = mod.default;
        if (cancelled || !Hls.isSupported()) return;
        const hls = new Hls({
          ...buildSelfHlsConfig({
            defaults: Hls.DefaultConfig,
            currentMasterUrl: () => playbackUrl,
            ensureFreshToken: () => Promise.resolve(),
            onAuthError: () => undefined,
            connection,
          }),
          // One segment is all that is wanted: the first frame. No worker spin-up for it.
          maxBufferLength: NEIGHBOR_MAX_BUFFER_SECONDS,
          maxMaxBufferLength: NEIGHBOR_MAX_BUFFER_SECONDS,
          backBufferLength: 0,
          enableWorker: false,
          startPosition: 0,
        });
        destroy = () => hls.destroy();
        hls.on(Hls.Events.FRAG_BUFFERED, (_event, data) => {
          if (data.frag.sn === "initSegment") return;
          hls.stopLoad();
        });
        // An error only means "no first frame": the poster stays (the real player does its own recovery).
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.fatal) hls.destroy();
        });
        hls.attachMedia(media);
        hls.loadSource(playbackUrl);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      media.removeEventListener("loadeddata", onLoadedData);
      media.removeEventListener("seeked", takeFrame);
      destroy?.();
      setFrameReady(false);
    };
  }, [loadMedia, playbackUrl, connection]);

  return (
    <div data-ghost-player="" data-frame-ready={frameReady ? "true" : "false"} className="relative -mx-4 mb-3 aspect-video overflow-hidden bg-black md:-mx-6 md:mb-4 lg:mx-0 lg:rounded-[22px]">
      {video.thumbnailUrl ? (
        <Image src={video.thumbnailUrl} alt="" fill loading="eager" data-ghost-poster="" sizes="(min-width: 1024px) 760px, 100vw" className="object-cover" />
      ) : null}
      {/* The first frame (drawn from the stream below), over the poster. */}
      <canvas ref={canvasRef} data-ghost-frame="" aria-hidden="true" className="absolute inset-0 h-full w-full bg-black object-contain" style={{ opacity: frameReady ? 1 : 0 }} />
      {/* Source of the frame: in the layout (so the stream picks the rung for this player size), drawn at 1% (a browser pulls frames only for a video it paints; the ghost itself is hidden and off to the side) and under the canvas. */}
      <video ref={mediaRef} muted playsInline preload="auto" tabIndex={-1} disablePictureInPicture aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" style={{ visibility: "visible", opacity: 0.01 }} />
      {/* The hidden-controls state of the real player: only the address, on the bottom edge (same classes, so the same CSS). */}
      <div className="mc-controls" aria-hidden="true">
        <div className="mc-bottom">
          <div className="pp-wm">{PLAYER_WATERMARK_TEXT}</div>
          <div className="mc-bar" />
        </div>
      </div>
    </div>
  );
}
