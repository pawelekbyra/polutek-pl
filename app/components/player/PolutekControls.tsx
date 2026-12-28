"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Captions as CaptionsLayer, Gesture, PlayButton, useMediaPlayer, useMediaState } from "@vidstack/react";
import { cn } from "@/lib/utils";
import { SpinnerArcIcon } from "../icons/MarkerUiIcons";
import { CaptionsSync, CaptionsToggleButton } from "./CaptionsToggle";
import { PlayerSettingsMenu } from "./PlayerSettingsMenu";
import { PlayerWatermark } from "./PlayerWatermark";
import { ChaptersMenu } from "./chapters/ChaptersMenu";
import { ChaptersMenuProvider } from "./chapters/chapters-menu-context";
import {
  DurationLabel,
  FullscreenToggleButton,
  PlayPauseButton,
  PipToggleButton,
  VolumeControl,
} from "./controls/ControlButtons";
import { InstantTapToggle } from "./controls/InstantTapToggle";
import { PlayIcon, ReplayIcon } from "./controls/PlayerIconSet";
import { ScrubBar } from "./controls/ScrubBar";
import { usePlayerCopy } from "./polutek-controls-copy";
import { QUIET_RELEASE_EVENTS, controlsRequired, isQuietStart, isReleasingEvent } from "./quiet-start";

/**
 * Rendered size of the centre glyph (`.mc-hero-icon`, `--mc-hero-glyph-size`: 27px on desktop, 18.5px on a phone; the disc around it is 48px / 36px since 2026-12-09) and the replay arrow's pen on screen. The set's thin
 * pen (ICON_PEN_PX 1.2px) looked frail next to the solid play triangle in the preview sheet, so the arrow uses 1.8px,
 * the weight at which it balances the filled triangle (still round caps, Marker path).
 */
const HERO_GLYPH_PX = 27;
const HERO_REPLAY_PEN_PX = 1.8;
const HERO_REPLAY_STROKE = Math.round(((HERO_REPLAY_PEN_PX * 24) / HERO_GLYPH_PX) * 1000) / 1000;

function CenterStage() {
  const copy = usePlayerCopy();
  const paused = useMediaState("paused");
  const waiting = useMediaState("waiting");
  const ended = useMediaState("ended");

  // One button, one class set: the ended state only swaps the glyph (replay arrow instead of the
  // play triangle) and the accessible name. Size, circle, shadow, hover and focus ring are shared
  // by construction, so the two cannot drift apart again. No visible label: the icon is the cue.
  const label = ended ? copy.replay : copy.play;

  return (
    <div
      className={cn("mc-center", ended && "mc-center--ended")}
      aria-hidden={!paused && !waiting}
    >
      {waiting ? (
        <div className="mc-spinner" role="status" aria-label={copy.buffering}>
          <SpinnerArcIcon className="mc-spinner-arc" />
        </div>
      ) : paused ? (
        <PlayButton className="mc-hero" aria-label={label} title={label}>
          {ended
            ? <ReplayIcon className="mc-hero-icon" testId="replay-icon" strokeWidth={HERO_REPLAY_STROKE} />
            : <PlayIcon solid className="mc-hero-icon" testId="play-icon" />}
        </PlayButton>
      ) : null}
    </div>
  );
}

/**
 * The player's own controls (no Vidstack layout, no Controls.Root: a plain div keeps Vidstack's CSS out of it).
 * One slim row over a bottom scrim, everything on one baseline play/pause (left) | progress track with the time chip |
 * duration (wide screens) | sound, captions, chapters, picture-in-picture, quality/settings, fullscreen. Narrow
 * screens drop the duration, the slider part of the volume, the chapters and picture-in-picture buttons (both stay
 * reachable from the settings menu), so a 360px phone keeps a long track. Visibility follows Vidstack's
 * `controlsVisible` (auto-hide after `controlsDelay`, shown on pointer activity and while paused).
 * Quiet start (quiet-start.ts): a player that starts by itself (`quietStart`) keeps the controls hidden from the first
 * frame until the viewer's first action; paused, ended, refused autoplay and errors show them as always.
 * The site address (PlayerWatermark) stands still in the top-right corner, outside the sliding bottom box, so it does
 * not move when the controls show or hide; it shares the size container (cq units) with the captions.
 */
export default function PolutekControls({ className, quietStart = false }: { className?: string; quietStart?: boolean }) {
  const player = useMediaPlayer();
  const vidstackVisible = useMediaState("controlsVisible");
  const started = useMediaState("started");
  const paused = useMediaState("paused");
  const ended = useMediaState("ended");
  const autoPlayError = Boolean(useMediaState("autoPlayError"));
  const failed = Boolean(useMediaState("error"));
  // `releasedRef` is read by the effects below in the same event as the viewer's action, before React has re-rendered.
  const releasedRef = useRef(false);
  const [released, setReleased] = useState(false);
  const release = useCallback(() => {
    if (releasedRef.current) return;
    releasedRef.current = true;
    setReleased(true);
  }, []);
  const required = controlsRequired({ started, paused, ended, autoPlayError, error: failed });
  const quiet = isQuietStart({ quietStart, released, started, paused, ended, autoPlayError, error: failed });

  // The viewer's first action on the player (tap, click, key, focus, mouse move) ends the quiet start.
  useEffect(() => {
    const el = player?.el;
    if (!quietStart || !el) return;
    const onAction = (event: Event) => {
      // The press on the start screen's own button starts the film; it is not a wish to see the controls.
      if (event.type !== "focusin" && event.target instanceof Element && event.target.closest(".pp-screen")) return;
      if (isReleasingEvent(event as Event & { pointerType?: string })) release();
    };
    for (const type of QUIET_RELEASE_EVENTS) el.addEventListener(type, onAction, true);
    return () => {
      for (const type of QUIET_RELEASE_EVENTS) el.removeEventListener(type, onAction, true);
    };
  }, [player, quietStart, release]);
  useEffect(() => {
    if (quietStart && required) release();
  }, [quietStart, required, release]);
  // Vidstack shows the controls on can-play and play; while quiet, hide them again so its state (captions position,
  // open menus) agrees with what is drawn. The class below already hides them in the same render, so nothing flashes.
  useEffect(() => {
    if (quietStart && !releasedRef.current && vidstackVisible) player?.controls?.hide(0);
  }, [quietStart, vidstackVisible, player]);
  const controlsVisible = vidstackVisible && !quiet;

  return (
    <ChaptersMenuProvider>
      <InstantTapToggle />
      <Gesture className="mc-gesture" event="dblpointerup" action="toggle:fullscreen" />
      <CaptionsSync />
      <CenterStage />
      <div className={cn("mc-controls", controlsVisible && "mc-controls--visible", className)}>
        <div className="mc-scrim" />
        <PlayerWatermark />
        <CaptionsLayer className="vds-captions" />
        <div className="mc-bottom">
          <div className="mc-bar">
            <PlayPauseButton />
            <div className="mc-track-area">
              <ScrubBar />
            </div>
            <DurationLabel />
            <div className="mc-group">
              <VolumeControl />
              <CaptionsToggleButton />
              <ChaptersMenu />
              <PipToggleButton />
              <PlayerSettingsMenu />
              <FullscreenToggleButton />
            </div>
          </div>
        </div>
      </div>
    </ChaptersMenuProvider>
  );
}
