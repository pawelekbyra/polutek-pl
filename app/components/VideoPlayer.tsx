"use client";

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
    MediaPlayer,
    MediaProvider,
    MEDIA_KEY_SHORTCUTS,
    Track, isHLSProvider,
    type MediaPlayerInstance,
    type MediaProviderAdapter,
} from '@vidstack/react';
import PolutekControls from './player/PolutekControls';
import { useVideoAccess } from './PremiumWrapper';
import { PublicVideoDTO as VideoType, type VideoTextTrackDTO } from '@/app/types/video';
import { PlayerErrorOverlay } from './PlayerErrorOverlay';
import { PlayerStateFrame } from './PlayerStateFrame';
import { PlayerStartLoading } from './PlayerLoadingState';
import { PlayerCover } from './player/PlayerCover';
import { useStartCover } from './player/useStartCover';
import { EndScreen, StartScreen, type UpNextVideo } from './player/PlayerScreens';
import {
    readSoundPreference,
    writeUserMuted,
    writeVolume,
} from './player/sound-preference';
import { useVideoProgress } from './player/useVideoProgress';
import { resolvePlaybackSource } from './playback-source';
import { shouldSendViewForPlaybackPosition } from './video-view-threshold';
import { usePlaybackTelemetry } from '@/lib/hooks/usePlaybackTelemetry';
import { usePlaybackQoe } from '@/lib/telemetry/client/use-playback-qoe';
import { buildSelfHlsConfig, createTokenFreshener, loadHlsLibrary, streamIdentity } from './player/self-hls';
import { writeCaptionsEnabled } from './player/captions';
import { useOptionalTx } from "@/lib/i18n/language-context";
import { announceVideoEnded } from './playlists/video-ended-event';
import { ChaptersParts } from './player/chapters/ChaptersParts';
import { CHAPTER_KEY_SHORTCUTS } from './player/chapters/chapter-keys';

// The player is on the home page above the fold: start fetching hls.js (our own chunk) right
// away, so it is ready before the playback plan arrives and the stream is never fetched twice
// (natively by the <video> element and again by hls.js).
if (typeof window !== 'undefined') void loadHlsLibrary().catch(() => undefined);

interface VideoPlayerProps {
    video: VideoType;
    onViewCounted?: () => void;
    /**
     * The viewer picked this video with a click or tap. That gesture lets the browser start it
     * with sound, so it does, unless the viewer muted the player themselves earlier in this
     * session (sound-preference.ts). Without it the start screen waits for a press (never a silent start).
     */
    startWithSound?: boolean;
    /** The viewer is signed in: the position is saved on the server (guests: in the browser). */
    signedIn?: boolean;
    /**
     * The signed-in viewer's saved position in this video: seconds, null (nothing to resume) or
     * undefined (not known yet). Ignored for guests. A `?t=` start in the address wins over it.
     */
    resumeSeconds?: number | null;
    /**
     * The site's player: starts by itself after a pick (`startWithSound`), else shows the start screen; the end screen
     * after the film. The embeddable player (app/embed) turns it off: there it is a plain paused player with its controls.
     */
    autoPlay?: boolean;
    /** The film offered on the end screen. */
    upNext?: UpNextVideo | null;
}


function normalizeTextTracks(tracks: VideoTextTrackDTO[] | undefined): VideoTextTrackDTO[] {
    if (!Array.isArray(tracks)) return [];

    return tracks.filter((track) => {
        const src = track.src?.trim();
        const label = track.label?.trim();
        const language = track.language?.trim();
        return Boolean(src && label && language && (track.kind === 'subtitles' || track.kind === 'captions'));
    });
}

// `keyShortcuts` REPLACES Vidstack's defaults, so spread them back in (Space/k, m, f, c, arrows, digits), minus the
// playback-speed keys ("<" / ">"): speed has one control, the settings menu (which remembers the choice); the
// shortcuts would change it silently and step down to 0.25x. Plus the next/previous chapter keys (chapter-keys.ts).
const PLAYER_KEY_SHORTCUTS = { ...MEDIA_KEY_SHORTCUTS, speedUp: '', slowDown: '', ...CHAPTER_KEY_SHORTCUTS };

// Vidstack's <MediaProvider> renders the stream as a <source type="application/x-mpegurl"> child of the
// <video> on its first render. Chrome now plays HLS natively (canPlayType says "maybe"), so with the
// default preload it started a second, native download of the playlists and first segments next to
// hls.js, which kept going after hls.js took the element over and competed with the start-up segment
// (measured on production 2026-12-08, docs/operations/VIDEO-PIPELINE.md §10). `preload="none"` on the
// element as rendered stops that; the provider sets the real preload when it loads the source (hls.js
// attaches its own MediaSource, Safari's native HLS gets `src` + preload from the provider).
const PLAYER_MEDIA_PROPS = { preload: 'none' } as React.HTMLAttributes<HTMLMediaElement>;

export default function VideoPlayer({ video, onViewCounted, startWithSound = false, signedIn = false, resumeSeconds, autoPlay = true, upNext }: VideoPlayerProps) {
    const { playbackPlan, refreshPlaybackPlan, renewPlaybackPlan, isLoading } = useVideoAccess();
    // The player never receives admin status from the session (the server decides); admin-only
    // diagnostics in the overlays stay off for viewers.
    const isAdmin = false;
    const [playerKey, setPlayerKey] = useState(0);
    const { source, tracking, player: playerConfig } = playbackPlan || {};
    const videoUrl = source?.playbackUrl;
    const videoSourceKind = source?.kind;
    // All available subtitle languages are mounted so viewers can choose a track in settings.
    const tx = useOptionalTx();
    const captionTracks = normalizeTextTracks(playerConfig?.textTracks);

    // One stream = one video version; a renewed token is the same stream. The player is mounted
    // with the URL it started with; later requests get the newest token (see player/self-hls.ts).
    const streamKey = streamIdentity(videoUrl);
    const [mountedStream, setMountedStream] = useState<{ key: string | null; url: string | undefined }>({ key: streamKey, url: videoUrl });
    if (mountedStream.key !== streamKey) setMountedStream({ key: streamKey, url: videoUrl });
    const latestUrlRef = useRef(videoUrl);
    const tokenExpiresAtRef = useRef<number | null>(null);
    const renewRef = useRef(renewPlaybackPlan);
    useEffect(() => {
        latestUrlRef.current = videoUrl;
        tokenExpiresAtRef.current = source?.expiresAt ? new Date(source.expiresAt).getTime() : null;
        renewRef.current = renewPlaybackPlan;
    }, [videoUrl, source?.expiresAt, renewPlaybackPlan]);
    // After a fatal error the stream is reloaded once with a fresh token, from the same position.
    const recoveryAttemptedRef = useRef(false);
    const resumeRef = useRef<{ time: number; play: boolean } | null>(null);
    const playStartedSentRef = useRef(false);

    const player = useRef<MediaPlayerInstance>(null);
    // Resume watching and the ?t= start (player/useVideoProgress.ts): the start position, the position
    // reports (every ~10 s, pause, tab close) (resuming is silent, like YouTube: no on-screen notice).
    const progress = useVideoProgress({
        playerRef: player,
        videoId: video.id,
        signedIn,
        serverPositionSeconds: signedIn ? resumeSeconds : null,
    });
    const progressRef = useRef(progress);
    useEffect(() => {
        progressRef.current = progress;
        startWithSoundRef.current = startWithSound;
    });
    // Sound. `muted` mirrors the player (and is what a remounted player starts with); until the
    // per-video reset below decides, the player is not mounted yet. `userMuted`: the viewer's own mute choice.
    const startWithSoundRef = useRef(startWithSound);
    const [muted, setMuted] = useState(true);
    const [userMuted, setUserMuted] = useState(false);
    // The volume the viewer last set (sound-preference.ts); the player is mounted with it.
    const [startVolume, setStartVolume] = useState(1);
    // Start screen (player/PlayerScreens.tsx): up until the viewer starts the film; a film picked by a click starts by itself.
    const [startRequested, setStartRequested] = useState(startWithSound);
    const awaitingStart = autoPlay && !startRequested;
    // Pressed before the media could play: `onCanPlay` starts it.
    const pendingPlayRef = useRef(false);
    const [hasEnded, setHasEnded] = useState(false);
    const [isMounted, setIsMounted] = useState(false);
    const [loadError, setLoadError] = useState<string | null>(null);
    const [hasStartedPlayback, setHasStartedPlayback] = useState(false);
    const [bufferingOverlayTimedOut, setBufferingOverlayTimedOut] = useState(false);
    const [canPlay, setCanPlay] = useState(false);
    // `play` fires when playback is requested, before a frame is on screen; the poster
    // overlay must stay until a frame actually renders, or the gap shows as a black
    // flash. `hasRenderedFrame` tracks the real first frame (`playing` / time > 0).
    const [hasRenderedFrame, setHasRenderedFrame] = useState(false);
    // The picture until the first frame (first frame of the version, else thumbnail; last frame on reload / switch).
    const startCover = useStartCover({
        videoId: video.id,
        streamKey,
        coverUrl: source?.coverUrl || null,
        posterUrl: source?.posterUrl || playerConfig?.poster || null,
        hasRenderedFrame,
    });
    const { keepFrameForReload } = startCover;
    const hasReached10s = useRef(false);
    const viewCountRequestInFlight = useRef(false);

    const sendEvent = usePlaybackTelemetry({
        videoId: video.id,
        playbackSessionId: tracking?.playbackSessionId,
        renewPlaybackPlan,
        playerRef: player,
    });
    // Startup, stalls, quality and errors go out with the page's analytics beacon (no request per event).
    const qoe = usePlaybackQoe(video.id, streamKey, player);

    // Token handling for hls.js requests: renew first when the token is about to expire (a tab
    // that slept for hours), and renew at once when the edge refused a request (401/403).
    const ensureFreshToken = useMemo(
        () => createTokenFreshener({ expiresAt: () => tokenExpiresAtRef.current, renew: () => renewRef.current() }),
        [],
    );
    const onDeliveryAuthError = useCallback(() => {
        void renewRef.current().catch(() => null);
    }, []);

    const handleProviderChange = useCallback((provider: MediaProviderAdapter | null) => {
        if (!isHLSProvider(provider) || videoSourceKind !== 'self_hls') return;
        // Our own pinned hls.js chunk, never the CDN default. Must be an arrow function: Vidstack
        // treats anything with a prototype as the hls.js class itself.
        provider.library = async () => {
            const mod = await loadHlsLibrary();
            provider.config = buildSelfHlsConfig({
                defaults: mod.default.DefaultConfig,
                currentMasterUrl: () => latestUrlRef.current,
                ensureFreshToken,
                onAuthError: onDeliveryAuthError,
                connection: (navigator as Navigator & { connection?: Parameters<typeof buildSelfHlsConfig>[0]['connection'] }).connection,
            });
            return mod;
        };
    }, [ensureFreshToken, onDeliveryAuthError, videoSourceKind]);

    const handleMediaError = useCallback(async () => {
        if (!recoveryAttemptedRef.current) {
            // Typical cause: the token expired while the tab slept and the edge answered 403.
            // Renew silently and reload the stream from the same position, once.
            recoveryAttemptedRef.current = true;
            const current = player.current;
            resumeRef.current = current ? { time: current.currentTime || 0, play: current.paused === false || pendingPlayRef.current } : null;
            // The new <video> starts black: the frame on screen now covers it until it plays (taken before the await).
            keepFrameForReload();
            const fresh = await renewRef.current().catch(() => null);
            const freshUrl = fresh?.source?.playbackUrl;
            if (freshUrl && streamIdentity(freshUrl) === streamKey) {
                setHasRenderedFrame(false);
                setCanPlay(false);
                setMountedStream({ key: streamKey, url: freshUrl });
                setPlayerKey((key) => key + 1);
                return;
            }
        }
        resumeRef.current = null;
        setLoadError(tx('Nie udało się załadować materiału wideo. Spróbuj ponownie za chwilę.', 'Could not load the video. Please try again in a moment.'));
        qoe.error('LOAD_FAILED', true);
    }, [qoe, keepFrameForReload, streamKey, tx]);

    const maybeSendView = useCallback(async (currentTimeSeconds: number, durationSeconds?: number) => {
        if (hasReached10s.current || viewCountRequestInFlight.current || !shouldSendViewForPlaybackPosition(currentTimeSeconds, durationSeconds)) return;

        viewCountRequestInFlight.current = true;
        const durationMs = Number.isFinite(durationSeconds) && durationSeconds && durationSeconds > 0
            ? Math.floor(durationSeconds * 1000)
            : 0;
        const result = await sendEvent('WATCHED_10_SECONDS', {
            positionMs: Math.floor(Math.max(0, currentTimeSeconds) * 1000),
            durationMs,
        });

        if (result.ok) {
            hasReached10s.current = true;
            if (result.viewCounted) onViewCounted?.();
        }

        viewCountRequestInFlight.current = false;
    }, [onViewCounted, sendEvent]);

    useEffect(() => {
        setIsMounted(true);
    }, []);

    useEffect(() => {
        setHasStartedPlayback(false);
        setCanPlay(false);
        setHasRenderedFrame(false);
        setHasEnded(false);
        setLoadError(null);
        // A film picked from the list starts by itself; any other change (back button) shows the start screen again.
        setStartRequested(startWithSoundRef.current);
        setHasEnded(false);
        pendingPlayRef.current = false;
        // Read here, not during render: sessionStorage does not exist on the server.
        const preference = readSoundPreference();
        const chosenMute = preference.muted === true;
        setUserMuted(chosenMute);
        setStartVolume(preference.volume ?? 1);
        // Every start follows the viewer's press (here or on the video list), so it has sound unless they chose mute.
        if (startWithSoundRef.current && !chosenMute) writeUserMuted(false);
        setMuted(chosenMute);
        setPlayerKey((key) => key + 1);
        hasReached10s.current = false;
        viewCountRequestInFlight.current = false;
        recoveryAttemptedRef.current = false;
        resumeRef.current = null;
        playStartedSentRef.current = false;
        // Only a different video/version restarts the player; a renewed token or session does not.
    }, [video.id, streamKey]);

    useEffect(() => {
        setBufferingOverlayTimedOut(false);
        const timer = setTimeout(() => setBufferingOverlayTimedOut(true), 15000);
        return () => clearTimeout(timer);
    }, [video.id, streamKey, startRequested]);

    useEffect(() => {
        if (!isMounted || !tracking?.playbackSessionId) return;
        const interval = setInterval(() => {
            if (player.current?.paused === false) sendEvent('HEARTBEAT');
        }, (tracking.heartbeatIntervalSeconds || 15) * 1000);
        return () => clearInterval(interval);
    }, [isMounted, tracking, sendEvent]);

    const autoPlayWanted = autoPlay && startWithSound && (playerConfig ? (playerConfig.autoplayAllowed && playerConfig.mutedAutoplay) : true);
    const resolvedSource = resolvePlaybackSource({
        kind: videoSourceKind,
        playbackUrl: videoUrl,
    });
    const showsErrorState = isMounted && !isLoading && (!playbackPlan || resolvedSource.mode === 'unavailable');
    const waitForPress = () => {
        pendingPlayRef.current = false;
        setStartRequested(false);
    };
    const play = () => void player.current?.play().catch(() => {
        // Refused (no gesture the browser accepts, low power mode): the start screen comes back, never a silent start.
        if (player.current?.paused !== false) waitForPress();
    });
    const moveFocusToPlayer = (keyboard: boolean) => {
        if (keyboard) player.current?.el?.focus();
    };
    const handleStart = ({ fromBeginning, keyboard }: { fromBeginning: boolean; keyboard: boolean }) => {
        if (fromBeginning) progress.startOver();
        setStartRequested(true);
        moveFocusToPlayer(keyboard);
        if (canPlay) return play();
        pendingPlayRef.current = true;
        // Safari counts only a play() made inside the press itself, so ask the element now if it already has its stream.
        const media = player.current?.el?.querySelector('video');
        if (media?.getAttribute('src')) void media.play().catch(() => undefined);
    };
    const handleReplay = ({ keyboard }: { keyboard: boolean }) => {
        moveFocusToPlayer(keyboard);
        void player.current?.play().catch(() => undefined);
    };

    // The spinner: from the start request to the first frame (independent of buffering).
    const startOverlayHidden = hasRenderedFrame || awaitingStart || (!autoPlay && canPlay);
    const startScreen = awaitingStart && (
        <StartScreen duration={video.duration} resumeSeconds={progress.resumeSeconds} onStart={handleStart} />
    );

    // PremiumWrapper owns the loading placeholder before this mounts. The pre-mount frame (also the server HTML) shows the
    // same cover + spinner, so no handoff flashes; the cover is fetched with high priority (the page's LCP picture).
    // Behind the start and end screens it is the film's thumbnail (chosen by the creator), else its first frame.
    const coverSources = [startCover.coverSrc, startCover.coverFallbackSrc];
    if (autoPlay && (!startWithSound || hasEnded)) coverSources.reverse();
    const cover = { src: coverSources[0], fallbackSrc: coverSources[1], priority: true };
    if (!isMounted || isLoading) {
        return (
            <div className="relative h-full w-full">
                <PlayerCover {...cover} />
                {startScreen || <PlayerStartLoading waitKey={video.id} />}
            </div>
        );
    }

    if (!playbackPlan) {
        return (
            <PlayerStateFrame>
                <PlayerErrorOverlay errorCode="NO_PLAYBACK_PLAN" onRetry={() => refreshPlaybackPlan()} isAdmin={isAdmin} />
            </PlayerStateFrame>
        );
    }

    if (resolvedSource.mode === 'unavailable') {
        const errorCode = resolvedSource.reason.startsWith('missing') ? 'NO_PLAYBACK_URL' : 'UNSUPPORTED_SOURCE';
        return (
            <PlayerStateFrame>
                <PlayerErrorOverlay errorCode={errorCode} onRetry={() => refreshPlaybackPlan()} isAdmin={isAdmin} />
            </PlayerStateFrame>
        );
    }

    // The URL the stream was mounted with (a renewed token alone never reloads it).
    const src = mountedStream.key === streamKey && mountedStream.url ? mountedStream.url : resolvedSource.src;

    return (
        <div ref={startCover.wrapperRef} className="relative h-full w-full min-h-0 overflow-hidden rounded-none border border-black/10 bg-black shadow-[0_18px_48px_rgba(15,23,42,0.16)] sm:min-h-[220px]">
            {loadError ? (
                <PlayerErrorOverlay
                    errorCode="MEDIA_LOAD_FAILED"
                    onRetry={() => {
                        setLoadError(null);
                        setHasStartedPlayback(false);
                        waitForPress();
                        setPlayerKey((key) => key + 1);
                        refreshPlaybackPlan?.();
                    }}
                    isAdmin={isAdmin}
                />
            ) : (
                <div className="relative h-full w-full" data-pp-starting={!startOverlayHidden && !bufferingOverlayTimedOut ? '' : undefined} data-pp-screen={awaitingStart ? 'start' : autoPlay && hasEnded ? 'end' : undefined}>
                    <MediaPlayer
                        key={playerKey}
                        ref={player}
                        className="polutek-vidstack-player h-full w-full"
                        title={playerConfig?.title || video.title || 'Video'}
                        src={src}
                        muted={muted}
                        volume={startVolume}
                        autoPlay={autoPlayWanted}
                        preload={autoPlay ? 'auto' : undefined}
                        playsInline
                        aspectRatio="16/9"
                        controlsDelay={4000}
                        keyShortcuts={PLAYER_KEY_SHORTCUTS}
                        onCanPlay={() => {
                            setCanPlay(true);
                            const resume = resumeRef.current;
                            if (resume && player.current) {
                                resumeRef.current = null;
                                if (resume.time > 0) player.current.currentTime = resume.time;
                                if (resume.play) void player.current.play().catch(() => undefined);
                            } else {
                                // Start where the address or the saved position says.
                                progressRef.current.applyStart();
                            }
                            if (pendingPlayRef.current) {
                                pendingPlayRef.current = false;
                                play();
                            }
                        }}
                        onPlay={() => {
                            setStartRequested(true);
                            setHasEnded(false);
                            setHasStartedPlayback(true);
                            qoe.playRequested();
                            // First play starts the watch clock, every later play resumes it
                            // (the server counts watch time between these and HEARTBEAT/PAUSE).
                            sendEvent(playStartedSentRef.current ? 'PLAY_RESUMED' : 'PLAY_STARTED');
                            playStartedSentRef.current = true;
                        }}
                        onPause={() => {
                            qoe.paused();
                            sendEvent('PLAY_PAUSED');
                            progress.saveNow(false);
                        }}
                        onVolumeChange={(detail: { muted: boolean }) => {
                            setMuted(detail.muted);
                            // Our own code only unmutes when the viewer has not chosen mute, so an
                            // unmute while that choice stands is the viewer's (e.g. volume slider).
                            if (!detail.muted && userMuted) {
                                writeUserMuted(false);
                                setUserMuted(false);
                            }
                        }}
                        // Only the viewer's own actions (mute button, "m" key) arrive as requests.
                        onMediaMuteRequest={() => {
                            writeUserMuted(true);
                            setUserMuted(true);
                        }}
                        // The volume slider and the arrow keys: remembered for the next load.
                        onMediaVolumeChangeRequest={(detail: number) => writeVolume(detail)}
                        onMediaUnmuteRequest={() => {
                            writeUserMuted(false);
                            setUserMuted(false);
                        }}
                        // The viewer's own captions switch (CC button, "c" key) is remembered.
                        onMediaTextTrackChangeRequest={(detail: { mode: string }) => {
                            writeCaptionsEnabled(detail.mode === 'showing');
                        }}
                        onEnded={() => {
                            setHasEnded(true);
                            qoe.ended();
                            void sendEvent('ENDED');
                            progress.saveNow(false);
                            if (player.current) void maybeSendView(player.current.currentTime, player.current.duration);
                            // The playlist queue on the watch page starts the next video from this (docs/architecture/playlists.md).
                            announceVideoEnded(video.id);
                        }}
                        onSeeking={() => {
                            setHasEnded(false);
                            qoe.seekStarted();
                        }}
                        onWaiting={() => qoe.waiting()}
                        onQualityChange={(quality) => qoe.qualityChanged(quality?.height, quality?.bitrate)}
                        onHlsError={(detail) => qoe.error(`hls:${detail.type}:${detail.details}`, detail.fatal)}
                        onAutoPlayFail={waitForPress}
                        onPlaying={() => {
                            setHasStartedPlayback(true);
                            setHasRenderedFrame(true);
                            recoveryAttemptedRef.current = false;
                            qoe.playing();
                            // Safety net: a start position not applied yet (late saved position).
                            progressRef.current.applyStart();
                        }}
                        onTimeUpdate={(event: any) => {
                            // The saved position set behind the start screen moves the time too: nothing was watched yet.
                            if (awaitingStart) return;
                            const detail = typeof event.detail === 'number'
                                ? { currentTime: event.detail, duration: player.current?.duration }
                                : event.detail || {};
                            const currentTime = Number.isFinite(detail.currentTime) ? detail.currentTime : player.current?.currentTime || 0;
                            const duration = Number.isFinite(detail.duration) ? detail.duration : player.current?.duration;
                            if (currentTime > 0 && !hasStartedPlayback) setHasStartedPlayback(true);
                            // Only a decoded frame counts (a start position set before playback moves the time too).
                            const media = player.current?.el?.querySelector('video');
                            if (currentTime > 0 && !hasRenderedFrame && (!media || (media.readyState >= 2 && !media.seeking))) setHasRenderedFrame(true);

                            progress.noteTime(currentTime, Number.isFinite(duration) && duration ? duration : null);
                            void maybeSendView(currentTime, duration);
                        }}
                        onProviderChange={handleProviderChange}
                        onError={(detail) => {
                            qoe.error(`media:${detail?.code ?? 0}`, false);
                            void handleMediaError();
                        }}
                    >
                        <MediaProvider mediaProps={PLAYER_MEDIA_PROPS}>
                            {captionTracks.map((captionTrack) => (
                                // No `default`: CaptionsSync applies the viewer's language/on-off choice.
                                <Track
                                    key={`${captionTrack.kind}:${captionTrack.language}:${captionTrack.src}`}
                                    src={captionTrack.src}
                                    kind={captionTrack.kind}
                                    label={captionTrack.label}
                                    language={captionTrack.language}
                                    type="vtt"
                                />
                            ))}
                        </MediaProvider>
                        {/* Over the <video>, under gestures, centre button and controls (they show over it on refused autoplay). */}
                        <PlayerCover {...cover} hidden={hasRenderedFrame && !awaitingStart && !(autoPlay && hasEnded)} />
                        <ChaptersParts videoId={video.id} chapters={playerConfig?.chapters} />
                        {(playerConfig ? playerConfig.controls : true) && <PolutekControls quietStart={autoPlay} />}
                        {startScreen}
                        {autoPlay && hasEnded && !awaitingStart && <EndScreen upNext={upNext} onReplay={handleReplay} />}
                    </MediaPlayer>
                    {!bufferingOverlayTimedOut && (
                        // The access check's spinner over the cover, until the first real frame (`canplay` comes before
                        // any segment with hls.js). After 15 s only the spinner goes; the cover stays (never black).
                        <div className="absolute inset-0 z-30 pointer-events-none">
                            <PlayerStartLoading hidden={startOverlayHidden} waitKey={video.id} />
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}
