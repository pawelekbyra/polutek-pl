import { describe, expect, it } from "vitest";
import { isGuestWallTile, isPremiumWallTile } from "@/app/components/channel/sidebar-guest-wall";

describe("isGuestWallTile", () => {
  const plain = { tier: "PUBLIC", premium: false, isUpcoming: false };
  it("guest: the wall on signed-in, premium and upcoming tiles, never on a plain public one", () => {
    expect(isGuestWallTile(false, plain)).toBe(false);
    expect(isGuestWallTile(false, { ...plain, tier: "LOGGED_IN" })).toBe(true);
    expect(isGuestWallTile(false, { ...plain, premium: true })).toBe(true);
    expect(isGuestWallTile(false, { ...plain, premium: true, tier: "LOGGED_IN" })).toBe(true);
    expect(isGuestWallTile(false, { ...plain, isUpcoming: true })).toBe(true);
  });
  it("signed in: never (own lock states apply)", () => {
    for (const tile of [plain, { ...plain, tier: "LOGGED_IN" }, { ...plain, premium: true }, { ...plain, isUpcoming: true }]) {
      expect(isGuestWallTile(true, tile)).toBe(false);
    }
  });
});

describe("isPremiumWallTile", () => {
  it("only a signed-in viewer the server marked", () => {
    expect(isPremiumWallTile(true, { premiumWall: true })).toBe(true);
    expect(isPremiumWallTile(false, { premiumWall: true })).toBe(false);
    expect(isPremiumWallTile(true, {})).toBe(false);
  });
});
