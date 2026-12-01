import type { AccessTier } from "@prisma/client";

/**
 * The retired `AccessTier.PATRON` value (CLAUDE.md §4.1: migration 20261005210000 removed it from the DB enum).
 * Several tests still feed a leftover "PATRON" row through the code to prove it is read as LOGGED_IN
 * (fail closed, `lib/access-tier.ts`). The generated Prisma enum no longer has the member, so it is typed
 * here once, with the single deliberate cast, instead of `AccessTier.PATRON` (a type error since the removal).
 */
export const LEGACY_PATRON_TIER = "PATRON" as unknown as AccessTier;
