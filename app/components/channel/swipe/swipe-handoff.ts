/**
 * What the ghost page leaves for the real page when a swipe commits: the picture of the neighbour's player (its first
 * frame, or the poster when no frame is ready). The real player's start-up frame shows it instead of black until the
 * first frame of the live stream arrives, so the switch from the ghost to the real page does not blink.
 * One entry, valid for a few seconds, read by the player of that video and cleared at its first frame.
 */
type Handoff = { videoId: string; src: string; at: number };

const HANDOFF_TTL_MS = 5000;
let pending: Handoff | null = null;

export function setSwipeHandoff(videoId: string, src: string): void {
  pending = { videoId, src, at: Date.now() };
}

/** The picture for this video's player (null when the video was not opened by a swipe, or it is too old). Not consuming: a re-render reads it again. */
export function takeSwipeHandoff(videoId: string): string | null {
  const entry = pending;
  if (!entry || entry.videoId !== videoId) return null;
  return Date.now() - entry.at <= HANDOFF_TTL_MS ? entry.src : null;
}

/** The live stream shows its first frame: the picture is no longer needed. */
export function clearSwipeHandoff(videoId: string): void {
  if (pending?.videoId === videoId) pending = null;
}

/** The first frame a ghost drew onto its canvas as a JPEG data URL, or null (no frame yet, or the canvas is tainted). */
export function frameFromCanvas(canvas: HTMLCanvasElement | null | undefined): string | null {
  if (!canvas || !canvas.width || !canvas.height || canvas.dataset.drawn !== "true") return null;
  try {
    return canvas.toDataURL("image/jpeg", 0.72);
  } catch {
    return null;
  }
}

/** Test hook. */
export function __resetSwipeHandoffForTests() {
  pending = null;
}
