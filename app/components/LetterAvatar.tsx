import { DEFAULT_AVATAR_URL } from "@/lib/auth/avatar";

/** Colours far apart from each other, all dark enough for a white letter. */
const COLORS = ["#7c3aed", "#db2777", "#ea580c", "#047857", "#0e7490", "#b91c1c", "#2563eb", "#854d0e"];

/** No picture of their own: nothing stored, or one of the default files every account starts with. */
export function isDefaultAvatar(src: string | null | undefined): boolean {
  return !src || src === DEFAULT_AVATAR_URL || src === "/default-avatar.jpg";
}

/**
 * The avatar of a person without a picture (owner 2026-12-28): the first letter of the nickname on a colour that stays
 * with that nickname. Fills its parent and is round by itself: the role ring turns the parent's clipping off.
 */
export function LetterAvatar({ name, label = "" }: { name: string; label?: string }) {
  const clean = name.trim();
  const letter = (Array.from(clean)[0] ?? "?").toLocaleUpperCase();
  let hash = 0;
  for (const char of clean) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return (
    <svg
      viewBox="0 0 64 64"
      className="block h-full w-full"
      data-letter-avatar={letter}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
    >
      <circle cx="32" cy="32" r="32" fill={COLORS[hash % COLORS.length]} />
      <text x="32" y="32" dy=".35em" textAnchor="middle" fontSize="30" fontWeight="700" fill="#fff">
        {letter}
      </text>
    </svg>
  );
}
