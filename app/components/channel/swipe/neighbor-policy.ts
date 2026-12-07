/**
 * When the neighbouring pages of the swipe may be prepared ahead of the gesture (docs/architecture/public-shell-and-player.md,
 * "Przesuwanie filmów palcem", "Gotowy kadr sąsiada"). Pure rules, tested in tests/unit/channel-swipe-neighbor-policy.test.ts.
 *
 * Two levels, because the cost is very different:
 *  - the page itself (layout, poster, description, first comments, playback plan) is a few small requests: allowed
 *    unless the viewer asked to save data;
 *  - the first media segment of both neighbours (hundreds of kilobytes) only on a connection that is known to be
 *    unmetered or fast: Wi-Fi or Ethernet, or a 4g-class link that does not report itself as cellular. A browser that
 *    cannot say what it is on (iOS Safari) is treated as "unknown": the first frame is then fetched on release, as before.
 */

export type NeighborConnection = { saveData?: boolean; effectiveType?: string; type?: string; downlink?: number };

const SLOW_TYPES = new Set(["slow-2g", "2g", "3g"]);

/** Data Saver on, or a very slow link: nothing is prepared ahead (the ghost is drawn from what the list has, on demand). */
export function neighborPrepareAllowed(connection: NeighborConnection | undefined): boolean {
  if (!connection) return true;
  if (connection.saveData) return false;
  return !(connection.effectiveType && SLOW_TYPES.has(connection.effectiveType));
}

/** The first segment of a neighbour's stream may be downloaded ahead. */
export function neighborMediaAllowed(connection: NeighborConnection | undefined): boolean {
  if (!connection || !neighborPrepareAllowed(connection)) return false;
  if (connection.type === "cellular") return false;
  if (connection.type === "wifi" || connection.type === "ethernet") return true;
  return connection.effectiveType === "4g";
}

/** Share of a single segment: the ghost's stream never buffers more than this many seconds (one segment is enough for the first frame). */
export const NEIGHBOR_MAX_BUFFER_SECONDS = 1;
