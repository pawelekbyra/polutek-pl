/**
 * Which tiles of the "next videos" panel a guest sees as the sign-in wall ("ZALOGUJ SIĘ", The Wall) instead of the
 * real thumbnail: everything that is not a plain PUBLIC video, i.e. "Dla zalogowanych", "Premium" and "Już wkrótce".
 * Independent of which tile is selected. Signed-in viewers never get it (see `isPremiumWallTile`).
 */
export function isGuestWallTile(
  signedIn: boolean,
  video: { tier?: string | null; premium: boolean; isUpcoming: boolean },
): boolean {
  if (signedIn) return false;
  return video.isUpcoming || video.premium || video.tier !== "PUBLIC";
}

/**
 * Which tiles a signed-in viewer without Premium sees as the brick wall with a padlock (`PremiumWallTile`) instead of the real thumbnail. The server
 * decides (`premiumWall`: on the Premium list, an upcoming premiere included, and no active access); a guest keeps
 * the sign-in wall above.
 */
export function isPremiumWallTile(signedIn: boolean, video: { premiumWall?: boolean }): boolean {
  return signedIn && video.premiumWall === true;
}
