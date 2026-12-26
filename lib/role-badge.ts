/**
 * The one public role of an account, shared by the comment section (pill and ring around the author's avatar) and the
 * top bar (ring around the viewer's own avatar), so the two can never disagree. Exactly one role at a time, most
 * important first: AUTHOR ("Twórca", owns a channel / is the video's creator) > VIP (an active PAID patron-zone access)
 * > BASE ("Normik", every other signed-in account). Tips and donations never produce a role; being an admin is not one.
 */
export type RoleBadgeKind = "AUTHOR" | "VIP" | "BASE";

export function pickRoleBadge(flags: { isCreator: boolean; isVip: boolean; isBase: boolean }): RoleBadgeKind | null {
  if (flags.isCreator) return "AUTHOR";
  if (flags.isVip) return "VIP";
  return flags.isBase ? "BASE" : null;
}

export function isRoleBadgeKind(value: unknown): value is RoleBadgeKind {
  return value === "AUTHOR" || value === "VIP" || value === "BASE";
}

/**
 * Ring per role (a decorative box-shadow ring; the role is also named in text). VIP = --chan-amber-bright, BASE grey =
 * --chan-muted (5.9:1 on white); both take the shared width and offset of ROLE_RING_SPACING, so no layout shift.
 * AUTHOR is different: a near-black ring (2 px, 3 px on the channel page) with a soft blue glow. It is
 * the one class "role-ring-author" (app/globals.css: box-shadow for the glow, a ::before band), so it carries its own width and
 * must NOT be combined with the Tailwind ring-* utilities (they would fight over box-shadow).
 */
export const ROLE_RING_COLOR: Record<RoleBadgeKind, string> = {
  AUTHOR: "role-ring-author",
  VIP: "ring-[var(--chan-amber-bright)]",
  BASE: "ring-[var(--chan-muted)]",
};
export const ROLE_RING_SPACING = "ring-2 ring-offset-2 ring-offset-[var(--chan-card)]";
/** role-ring-fill (app/globals.css): the photo covers the 2 px gap and reaches the ring, as the Creator's does (owner 2026-12-26). */
export const ROLE_RING_BASE = `border-transparent role-ring-fill ${ROLE_RING_SPACING}`;

export function roleRingClass(kind: RoleBadgeKind): string {
  if (kind === "AUTHOR") return `border-transparent ${ROLE_RING_COLOR.AUTHOR}`;
  return `${ROLE_RING_BASE} ${ROLE_RING_COLOR[kind]}`;
}

/**
 * Ring of a CHANNEL / CREATOR avatar (not a viewer's): always the Creator ring (near-black with a blue glow),
 * identical to the Creator ring in comments and the top bar. Used where the avatar is the channel's (row under the player, channel header,
 * subscription list), so the creator looks the same everywhere. Keeps the element's own border (no border-transparent),
 * because those avatars already sit in a bordered frame; the ring is a box-shadow, so it never moves the layout.
 */
export const CREATOR_AVATAR_RING = ROLE_RING_COLOR.AUTHOR;
