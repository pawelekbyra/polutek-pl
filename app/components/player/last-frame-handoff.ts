/**
 * The last visible frame of a player that is going away (the viewer switched videos, the access check runs again,
 * the stream is reloaded after an error), kept for the few hundred milliseconds until the next picture is ready, so
 * the player area never goes black in between (docs/architecture/public-shell-and-player.md, "Okładka i ostatnia
 * klatka"). One frame per page, in memory only: never stored, never sent anywhere.
 *
 * The frame is drawn into a canvas that is only ever DISPLAYED (copied into another canvas), never read back, so a
 * cross-origin video (Safari's native HLS) works too: a tainted canvas may still be drawn and shown.
 */

/** A frame older than this is not shown any more (a stale picture of another moment is worse than the spinner). */
export const LAST_FRAME_MAX_AGE_MS = 8_000;
/** Long side of the kept copy: enough for a picture that is on screen for well under a second. */
const MAX_SIDE = 1280;

type Stash = { canvas: HTMLCanvasElement; at: number };
let stash: Stash | null = null;

/**
 * Keeps the frame `video` shows right now. Does nothing (and keeps an earlier frame) when the element has no
 * decoded frame (`readyState` below HAVE_CURRENT_DATA, no size): a player that never showed a picture leaves
 * the previous one in place.
 */
export function captureLastFrame(video: HTMLVideoElement | null | undefined, now = Date.now()): boolean {
  if (!video || typeof document === "undefined") return false;
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!(width > 0 && height > 0) || video.readyState < 2) return false;
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  try {
    const ctx = canvas.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  } catch {
    return false;
  }
  stash = { canvas, at: now };
  return true;
}

/** The kept frame if it is fresh enough, else null. Not consumed: every view until the next picture may show it. */
export function peekLastFrame(now = Date.now()): HTMLCanvasElement | null {
  if (!stash) return null;
  if (now - stash.at > LAST_FRAME_MAX_AGE_MS) {
    stash = null;
    return null;
  }
  return stash.canvas;
}

/** Drops the kept frame: the new video shows its own picture, or the area shows a lock/error instead. */
export function clearLastFrame(): void {
  stash = null;
}

/** Draws the kept frame into `target` (sized to it). Returns false when there is nothing to show. */
export function paintLastFrame(target: HTMLCanvasElement, now = Date.now()): boolean {
  const source = peekLastFrame(now);
  if (!source) return false;
  target.width = source.width;
  target.height = source.height;
  try {
    const ctx = target.getContext("2d");
    if (!ctx) return false;
    ctx.drawImage(source, 0, 0);
    return true;
  } catch {
    return false;
  }
}
