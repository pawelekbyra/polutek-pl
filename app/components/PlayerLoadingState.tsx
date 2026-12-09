"use client";

import React, { useLayoutEffect, useRef } from "react";
import { SpinnerArcIcon } from "./icons/MarkerUiIcons";
import { PlayerStateFrame } from "./PlayerStateFrame";
import { cn } from "@/lib/utils";
import { useOptionalTx } from "@/lib/i18n/language-context";
import { PlayerCover } from "./player/PlayerCover";
import { loaderElapsedMs, spinnerDelayMs } from "./player/loader-epoch";

interface PlayerLoadingStateProps {
  className?: string;
  fill?: boolean;
  variant?: "default" | "thumbnail" | "thumbnailCompact";
  /** The video being started (spinner delay shared with the player's own start-up view). */
  waitKey?: string;
}

/**
 * Start-up spinner of the full-size player: a transparent layer over the cover (player/PlayerCover.tsx: the
 * video's first frame, or the last frame of the previous video during a switch; owner's decision 2026-12-08,
 * replacing the black frame of 2026-10-04) with a small spinner that fades in only if the start takes longer than
 * ~0.45 s, so fast switches never flash a spinner. The same view is shown before the playback plan, before the
 * player mounts and on top of the mounted player until its first frame. `hidden` fades the layer out once the
 * first real frame plays (or autoplay is refused: then the cover stays with the play button).
 *
 * `waitKey` (the video id) makes the ~0.45 s delay count from the FIRST of these views (player/loader-epoch.ts):
 * each handover mounts a new element, and a restarted CSS delay left up to ~0.75 s without a spinner.
 *
 * The spinner stays for as long as the frame is shown: there is no "media can play" exception.
 * With hls.js the media element reports `canplay` before any segment has arrived (measured on
 * production 2026-12-08: `canplay` at readyState 0, the first frame 1-4 s later), so hiding the
 * spinner there left a plain black box for most of the start-up (docs/operations/VIDEO-PIPELINE.md §10).
 */
export function PlayerStartLoading({
  hidden = false,
  waitKey,
}: {
  hidden?: boolean;
  waitKey?: string;
}) {
  const tx = useOptionalTx();
  const spinnerRef = useRef<HTMLDivElement>(null);
  // After mount only (the server-rendered HTML keeps the CSS default), so hydration sees the same markup.
  useLayoutEffect(() => {
    if (!waitKey || !spinnerRef.current) return;
    spinnerRef.current.style.animationDelay = `${spinnerDelayMs(loaderElapsedMs(waitKey))}ms`;
  }, [waitKey]);
  return (
    <div
      className={cn(
        "polutek-start-loader",
        hidden && "polutek-start-loader--hidden",
      )}
      role={hidden ? undefined : "status"}
      aria-live="polite"
      aria-label={hidden ? undefined : tx("Ładowanie filmu…", "Loading video…")}
      aria-hidden={hidden || undefined}
      data-testid="player-start-loading"
    >
      <div ref={spinnerRef} className="polutek-start-loader-spinner mc-spinner" aria-hidden="true">
        <SpinnerArcIcon className="mc-spinner-arc" />
      </div>
      <style jsx global>{`
        .polutek-start-loader { position:absolute; inset:0; overflow:hidden; background:transparent; opacity:1; transition:opacity 260ms cubic-bezier(0.16,1,0.3,1); }
        .polutek-start-loader--hidden { opacity:0; }
        .polutek-start-loader-spinner { position:absolute; left:50%; top:50%; margin:-24px 0 0 -24px; opacity:0; animation:polutek-start-spinner-in 300ms ease 450ms forwards; }
        .polutek-start-loader--hidden .polutek-start-loader-spinner { animation:none; opacity:0; }
        .polutek-start-loader--hidden .mc-spinner-arc { animation:none; }
        @keyframes polutek-start-spinner-in { to { opacity:1; } }
        @media (prefers-reduced-motion:reduce) {
          .polutek-start-loader { transition:none; }
          .polutek-start-loader-spinner { animation-duration:1ms; animation-timing-function:linear; }
        }
      `}</style>
    </div>
  );
}

/** Compact loading indicator for thumbnail-sized player states: the same Marker arc as the player's buffering mark, in the brand blue on the light frame. */
export function PlayerLoadingIndicator() {
  return (
    <div className="polutek-player-loader" role="status" aria-live="polite">
      <div className="polutek-player-loader-mark mc-spinner" aria-hidden="true">
        <SpinnerArcIcon className="mc-spinner-arc" />
      </div>
      <style jsx global>{`
        .polutek-player-loader { position:relative; display:flex; width:100%; height:100%; flex-direction:column; align-items:center; justify-content:center; overflow:hidden; color:var(--chan-ink,#111827); background:radial-gradient(circle at 50% 38%,var(--cm-blue-12),transparent 44%),var(--chan-nav,#f7f9fc); font-family:var(--font-geist-sans),sans-serif; }
        .polutek-player-loader::before { content:""; position:absolute; inset:5px; border:1px solid var(--cm-line-76); border-radius:10px; box-shadow:inset 0 1px 0 rgba(255,255,255,.5); }
        .polutek-player-loader-mark.mc-spinner { width:32px; height:32px; color:var(--chan-blue,#2563eb); filter:none; }
        .polutek-player-loader-mark .mc-spinner-arc { width:32px; height:32px; }
        @media (prefers-reduced-motion:no-preference) {
          .polutek-player-loader-mark { animation:polutek-loader-in 420ms cubic-bezier(0.16,1,0.3,1) both; }
        }
        @keyframes polutek-loader-in { from { opacity:0; transform:translateY(5px) scale(.96); } to { opacity:1; transform:translateY(0) scale(1); } }
      `}</style>
    </div>
  );
}

/**
 * Unified loading state for the video player area: the dark start-up frame for the
 * full-size player, the compact branded indicator for thumbnail-sized variants.
 */
export function PlayerLoadingState({
  className,
  fill = false,
  variant = "default",
  waitKey,
}: PlayerLoadingStateProps) {
  if (variant === "default") {
    // No plan yet, so no cover URL: during a switch the last frame of the previous video stays here (never black).
    return (
      <PlayerStateFrame className={className} fill={fill}>
        <PlayerCover />
        <PlayerStartLoading waitKey={waitKey} />
      </PlayerStateFrame>
    );
  }

  return (
    <PlayerStateFrame
      className={cn(className, "rounded-lg")}
      fill={fill || variant === "thumbnailCompact"}
    >
      <PlayerLoadingIndicator />
    </PlayerStateFrame>
  );
}
