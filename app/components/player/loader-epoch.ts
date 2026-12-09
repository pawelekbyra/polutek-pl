/**
 * One start-up wait per video, however many loading views it passes through. The player area shows the start-up
 * spinner first in PremiumWrapper (access check), then in VideoPlayer before and after it mounts the stream; each is
 * a new element, so a plain CSS delay restarted the ~450 ms "don't flash a spinner on a fast start" wait at every
 * handover and the viewer saw up to ~0.75 s with no spinner at all. The spinner now counts from the FIRST view of
 * this video's wait: a later view that starts after the delay shows the spinner at once.
 */

/** The spinner fades in only after this long (fast starts never flash it). */
export const SPINNER_DELAY_MS = 450;
/** A wait older than this is a new wait (e.g. the same video picked again later). */
const STALE_MS = 60_000;

const starts = new Map<string, number>();

/** Milliseconds since the current wait for `key` began; starts the wait on the first call. */
export function loaderElapsedMs(key: string, now = Date.now()): number {
  const start = starts.get(key);
  if (start === undefined || now - start > STALE_MS) {
    starts.set(key, now);
    return 0;
  }
  return now - start;
}

/** The wait for `key` is over (the first frame is on screen): the next wait starts from zero. */
export function endLoaderWait(key: string): void {
  starts.delete(key);
}

/** CSS animation-delay for the spinner of a view that appears `elapsedMs` into the wait (negative = already due). */
export function spinnerDelayMs(elapsedMs: number): number {
  return SPINNER_DELAY_MS - Math.max(0, elapsedMs);
}
