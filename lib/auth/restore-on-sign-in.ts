import type { BetterAuthPlugin } from "better-auth";
import { createAuthMiddleware } from "better-auth/api";
import { restoreAfterPasswordSignIn } from "./hooks";

/**
 * DP02 with two-step verification: `beforeSessionCreate` leaves a scheduled deletion alone at the password step.
 * Placed after the twoFactor plugin, this hook sees `newSession` only when that plugin kept the session.
 */
export function restoreScheduledDeletion() {
  return {
    id: "restore-scheduled-deletion",
    hooks: {
      after: [{
        matcher: (context) => context.path === "/sign-in/email",
        handler: createAuthMiddleware(async (ctx) => {
          const userId = ctx.context.newSession?.user.id;
          if (userId) await restoreAfterPasswordSignIn(userId);
        }),
      }],
    },
  } satisfies BetterAuthPlugin;
}
