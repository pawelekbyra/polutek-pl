"use client";

import React from "react";
import Image from "next/image";
import { parseDurationText } from "@/lib/video-progress-rules";
import { useOptionalTx } from "@/lib/i18n/language-context";
import AccessLockOverlay from "../AccessLockOverlay";
import { PremiumWallTile } from "../PremiumWallTile"; // patron zone

/**
 * The player's two still screens (owner 2026-12-29; docs/architecture/public-shell-and-player.md, "Ekran startowy i
 * końcowy"). They lie over the cover picture (PlayerCover) inside the player, so they also show in fullscreen, and
 * replace the control bar while they are up (`[data-pp-screen]` in globals.css).
 *
 *  - StartScreen: the page was opened, so nothing plays by itself. One press starts the film with sound. The button is a
 *    word in the bottom-left corner, not a second play triangle next to the one in the logo; the picture stays clear.
 *  - EndScreen: the film ended. Play it again, or go to the next one.
 */
export type UpNextVideo = {
  title: string;
  thumbnailUrl: string | null;
  /** The picture this viewer may not see is replaced by the same wall as in the video list. */
  wall: "login" | "premium" | null;
  onSelect: () => void;
};

/** `event.detail` is 0 when a button is pressed from the keyboard: the focus then moves on to the player. */
const fromKeyboard = (event: React.MouseEvent) => event.detail === 0;

export function StartScreen({
  duration,
  resumeSeconds,
  onStart,
}: {
  /** The film's length as text ("12:40"), for the "how far" line. */
  duration?: string | null;
  /** The place this viewer stopped at, null when there is nothing to resume. */
  resumeSeconds: number | null;
  onStart: (options: { fromBeginning: boolean; keyboard: boolean }) => void;
}) {
  const tx = useOptionalTx();
  const total = parseDurationText(duration);
  return (
    // A press anywhere on the picture starts the film; the button is what keyboards and screen readers use. The handler
    // is on the screen itself: an overlay drawn by the button shrinks with the site's pressed-button style.
    <div className="pp-screen pp-screen--start" data-testid="player-start-screen" onClick={(event) => onStart({ fromBeginning: false, keyboard: fromKeyboard(event) })}>
      <button type="button" className="pp-act">
        {resumeSeconds ? tx("Oglądaj dalej", "Continue watching") : tx("Oglądaj", "Watch")}
      </button>
      {resumeSeconds ? (
        <button type="button" className="pp-act pp-act--quiet" onClick={(event) => {
          event.stopPropagation(); // not also the screen's "continue"
          onStart({ fromBeginning: true, keyboard: fromKeyboard(event) });
        }}>
          {tx("Od początku", "From the start")}
        </button>
      ) : null}
      {resumeSeconds && total ? (
        <span className="pp-resume-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (resumeSeconds / total) * 100)}%` }} /></span>
      ) : null}
    </div>
  );
}

export function EndScreen({ upNext, onReplay }: { upNext?: UpNextVideo | null; onReplay: (options: { keyboard: boolean }) => void }) {
  const tx = useOptionalTx();
  return (
    <div className="pp-screen pp-screen--end" data-testid="player-end-screen">
      <button type="button" className="pp-act" onClick={(event) => onReplay({ keyboard: fromKeyboard(event) })}>
        {tx("Jeszcze raz", "Play again")}
      </button>
      {upNext && (
        <button type="button" className="pp-next" onClick={upNext.onSelect} data-testid="player-up-next">
          <span className="pp-next-label">{tx("Następny film", "Next video")}</span>
          <span className="pp-next-picture">
            {upNext.wall === "login" ? (
              <AccessLockOverlay state="LOGIN_REQUIRED" variant="thumbnailCompact" />
            ) : upNext.wall === "premium" ? (
              <PremiumWallTile />
            ) : upNext.thumbnailUrl ? (
              <Image src={upNext.thumbnailUrl} alt="" fill sizes="300px" className="object-cover" />
            ) : null}
          </span>
          <span className="pp-next-title">{upNext.title}</span>
        </button>
      )}
    </div>
  );
}
