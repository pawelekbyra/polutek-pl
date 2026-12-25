// Shared constants of the device matrix smoke (seeded data: scripts/dev/seed-local-premium.ts).
import path from "node:path";

export const AUTH_ROLES = ["premium", "user"] as const;
export type AuthRole = (typeof AUTH_ROLES)[number];

/** Storage state written by global-setup (git-ignored .local-dev/, same place as scripts/dev/playwright-login.mjs). */
export const authFile = (role: AuthRole): string => path.resolve(process.cwd(), ".local-dev", `e2e-device-auth-${role}.json`);

/** A seeded free video that is part of the playlist. */
export const WATCH_PATH = "/watch/local-hero";
export const PREMIUM_OFFER_PATH = "/premium";

export const WARMUP_PATHS = ["/", WATCH_PATH, PREMIUM_OFFER_PATH];
