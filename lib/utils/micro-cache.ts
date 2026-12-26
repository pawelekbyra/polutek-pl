/**
 * A few seconds of memory for data that is the same for every guest, so a wave of visits asks the database once and
 * not once per visitor. Lives in this process only. Never put anything about one viewer here (session, access,
 * playback plan): the key must describe everything the answer depends on.
 */
export type MicroCache = <T>(key: string, load: () => Promise<T>, keep?: (value: T) => boolean) => Promise<T>;

export function createMicroCache({ ttlMs, maxEntries = 200, now = Date.now }: { ttlMs: number; maxEntries?: number; now?: () => number }): MicroCache {
  const entries = new Map<string, { expiresAt: number; value: Promise<unknown> }>();
  return <T>(key: string, load: () => Promise<T>, keep: (value: T) => boolean = () => true): Promise<T> => {
    const hit = entries.get(key);
    if (hit && hit.expiresAt > now()) return hit.value as Promise<T>;
    const value = load();
    const entry = { expiresAt: now() + ttlMs, value };
    entries.delete(key);
    entries.set(key, entry);
    if (entries.size > maxEntries) entries.delete(entries.keys().next().value as string);
    const drop = () => {
      if (entries.get(key) === entry) entries.delete(key);
    };
    // A failure (or an answer not worth keeping) must not be repeated to the next visitors.
    value.then((v) => { if (!keep(v)) drop(); }, drop);
    return value;
  };
}
