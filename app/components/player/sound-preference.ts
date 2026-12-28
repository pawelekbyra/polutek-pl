/**
 * The viewer's sound choice, remembered in this browser (localStorage) so a reload, a new tab or a
 * later visit restores it: `muted` (true = the viewer muted the player, false = the viewer heard
 * the sound and kept it, null = no choice yet) and the `volume` they set.
 *
 * Written only by actions the viewer took (mute button, "m", slider, picking a video from the
 * list). Nothing on the site starts muted by itself (docs/operations/PLAYER-SOUND.md).
 */
const STORAGE_KEY = "polutek:player-sound";

export type SoundPreference = { muted: boolean | null; volume: number | null };

// Mirror for the current document, so the choice still holds for the tab when storage is blocked.
let memory: SoundPreference | null = null;

function sanitize(value: unknown): SoundPreference {
  const raw = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const volume = typeof raw.volume === "number" && Number.isFinite(raw.volume) && raw.volume > 0 && raw.volume <= 1 ? raw.volume : null;
  return { muted: typeof raw.muted === "boolean" ? raw.muted : null, volume };
}

export function readSoundPreference(): SoundPreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) return (memory = sanitize(JSON.parse(stored)));
  } catch {
    // Blocked storage or a damaged value: fall through to the in-document mirror.
  }
  return memory ?? { muted: null, volume: null };
}

function update(patch: Partial<SoundPreference>): void {
  memory = { ...readSoundPreference(), ...patch };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(memory));
  } catch {
    // Private mode or blocked storage: the choice then lasts only for this document.
  }
}

export function writeUserMuted(muted: boolean): void {
  update({ muted });
}

/** Remembers the volume the viewer set (0 is a mute, not a volume, and is ignored). */
export function writeVolume(volume: number): void {
  if (!(volume > 0 && volume <= 1)) return;
  if (readSoundPreference().volume === volume) return;
  update({ volume });
}

/** @internal test helper */
export function resetSoundPreferenceForTests(): void {
  memory = null;
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear.
  }
}
