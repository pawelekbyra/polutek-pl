/**
 * Quiet start of the player controls: a video that starts by itself (the page opened, reloaded, or switched to another video)
 * shows NO controls from its first frame, only the site address on the bottom edge. They come on the viewer's first
 * action on the player (tap or click, key, focus, mouse move) and then hide after the usual idle time, exactly as before.
 *
 * "Quiet" ends for good (the player's own logic decides from then on) when the viewer acts, and at once, without any
 * action, whenever the controls must be there: the video is paused after it had started (the viewer's pause), it ended,
 * autoplay was refused (the paused player with its play button) or the media failed. Players that do not start by themselves
 * (embed) are never quiet. Tested in tests/unit/player/quiet-start.test.ts.
 */
export type QuietStartInput = {
  /** The player starts by itself (`autoPlay`). */
  quietStart: boolean;
  /** The viewer has acted on the player since it mounted. */
  released: boolean;
  started: boolean;
  paused: boolean;
  ended: boolean;
  autoPlayError: boolean;
  error: boolean;
};

/** The controls must be visible whatever "quiet" says. */
export function controlsRequired(input: Pick<QuietStartInput, "started" | "paused" | "ended" | "autoPlayError" | "error">): boolean {
  return (input.started && input.paused) || input.ended || input.autoPlayError || input.error;
}

export function isQuietStart(input: QuietStartInput): boolean {
  return input.quietStart && !input.released && !controlsRequired(input);
}

/** Events on the player that count as "the viewer acted" (mouse move only for a mouse or pen: a finger has no hover). */
export const QUIET_RELEASE_EVENTS = ["pointerup", "touchend", "keydown", "focusin", "pointermove"] as const;

export function isReleasingEvent(event: Pick<Event, "type"> & { pointerType?: string }): boolean {
  if (event.type === "pointermove") return event.pointerType === "mouse" || event.pointerType === "pen";
  return (QUIET_RELEASE_EVENTS as readonly string[]).includes(event.type);
}
