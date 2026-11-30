import type { AppContext } from "@/lib/modules/shared/app-context";
import { recordAuditEvent } from "@/lib/modules/audit";
import {
  CHANNEL_DELETION_GRACE_DAYS,
  countUnpurgedOwnedChannels,
  hideOwnedChannelsInTx,
  ownsMainChannel,
  restoreOwnedChannelsInTx,
} from "@/lib/modules/channel";
import { resolveEmailLanguage, sendAccountDeletionScheduledEmail } from "@/lib/modules/email";
import { logger } from "@/lib/logger";

/**
 * DP02 (owner decision 2026-11-30), K26: a channel owner who deletes the account gets 30 days to change their mind.
 *
 * - Request (`scheduleOwnerAccountDeletion`): signed out everywhere, every owned channel hidden at once (previous
 *   status kept in a snapshot), `User.deletionScheduledAt` = now + 30 days, one audit row, one e-mail with the date.
 *   Nothing is anonymized yet, so the account can come back.
 * - Change of mind (`cancelScheduledAccountDeletion`): signing in before the date (Better Auth
 *   `session.create.before`, lib/auth/hooks.ts) clears the schedule and puts the channels back as they were.
 *   After the date the sign-in is refused.
 * - After the date: /api/cron/purge-expired-deletions purges the channels (videos and their R2 objects through the
 *   existing STORAGE_CLEANUP job) and runs the regular AccountDeletionCleanupUseCase (anonymized tombstone, payments
 *   kept and anonymized, never deleted).
 *
 * An account without channels is deleted at once as before (privacy policy: no reason to keep it). The owner of the
 * platform's main channel cannot delete the account (transfer the channel first). Every step is idempotent.
 */
export const ACCOUNT_DELETION_GRACE_DAYS = CHANNEL_DELETION_GRACE_DAYS;
const DAY_MS = 24 * 60 * 60 * 1000;

export type ScheduleOwnerDeletionResult =
  /** No channel: the caller deletes the account at once (AccountDeletionCleanupUseCase). */
  | { kind: "NOT_A_CHANNEL_OWNER" }
  | { kind: "MAIN_CHANNEL_OWNER" }
  | { kind: "ALREADY_DELETED" }
  | { kind: "SCHEDULED"; deleteAfter: Date; channelsHidden: number; alreadyScheduled: boolean };

export async function scheduleOwnerAccountDeletion(ctx: AppContext, input: { userId: string }): Promise<ScheduleOwnerDeletionResult> {
  const now = ctx.now();
  type Outcome = ScheduleOwnerDeletionResult | { kind: "SCHEDULED_NEW"; deleteAfter: Date; channelsHidden: number; email: string; language: string };
  const outcome = await ctx.db.writeTransaction(async (tx): Promise<Outcome> => {
    // One request at a time per account (double click, two tabs): the second one sees the schedule.
    const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE`;
    if (locked.length === 0) return { kind: "ALREADY_DELETED" };
    const user = await tx.user.findUniqueOrThrow({
      where: { id: input.userId },
      select: { email: true, isDeleted: true, language: true, deletionScheduledAt: true },
    });
    if (user.isDeleted) return { kind: "ALREADY_DELETED" };
    if (await ownsMainChannel(tx, input.userId)) return { kind: "MAIN_CHANNEL_OWNER" };
    if (!user.deletionScheduledAt && (await countUnpurgedOwnedChannels(tx, input.userId)) === 0) return { kind: "NOT_A_CHANNEL_OWNER" };

    const alreadyScheduled = Boolean(user.deletionScheduledAt);
    const deleteAfter = user.deletionScheduledAt ?? new Date(now.getTime() + ACCOUNT_DELETION_GRACE_DAYS * DAY_MS);
    if (!alreadyScheduled) {
      await tx.user.update({ where: { id: input.userId }, data: { deletionRequestedAt: now, deletionScheduledAt: deleteAfter } });
    }
    // Signed out everywhere: the next sign-in is the decision to keep the account.
    await tx.session.deleteMany({ where: { userId: input.userId } });
    const hidden = await hideOwnedChannelsInTx(ctx, tx, { userId: input.userId, deleteAfter, now });
    if (alreadyScheduled) return { kind: "SCHEDULED", deleteAfter, channelsHidden: hidden.length, alreadyScheduled: true };

    await recordAuditEvent(ctx, {
      action: "USER_ACCOUNT_DELETION_SCHEDULED",
      targetType: "User",
      targetId: input.userId,
      metadata: { deleteAfter: deleteAfter.toISOString(), graceDays: ACCOUNT_DELETION_GRACE_DAYS, channelsHidden: hidden.length },
    }, tx);
    return { kind: "SCHEDULED_NEW", deleteAfter, channelsHidden: hidden.length, email: user.email, language: user.language };
  });

  if (outcome.kind !== "SCHEDULED_NEW") return outcome;
  // The message for the creator (DP02): the date and how to change their mind. Best effort, never blocks the deletion.
  await sendAccountDeletionScheduledEmail(outcome.email, outcome.deleteAfter, resolveEmailLanguage(outcome.language)).catch((error) => {
    logger.error("[OwnerAccountDeletion] scheduled-deletion e-mail failed", error instanceof Error ? error.message : String(error));
  });
  return { kind: "SCHEDULED", deleteAfter: outcome.deleteAfter, channelsHidden: outcome.channelsHidden, alreadyScheduled: false };
}

export type CancelScheduledDeletionResult =
  | { kind: "NONE" }
  /** The grace period is over: the account is waiting for the purge and cannot come back. */
  | { kind: "EXPIRED" }
  | { kind: "RESTORED"; channelsRestored: number };

/** The owner changed their mind (signed in before the date): the schedule goes, the hidden channels come back. */
export async function cancelScheduledAccountDeletion(ctx: AppContext, input: { userId: string }): Promise<CancelScheduledDeletionResult> {
  const now = ctx.now();
  return ctx.db.writeTransaction(async (tx): Promise<CancelScheduledDeletionResult> => {
    const locked = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "User" WHERE "id" = ${input.userId} FOR UPDATE`;
    if (locked.length === 0) return { kind: "NONE" };
    const user = await tx.user.findUniqueOrThrow({ where: { id: input.userId }, select: { isDeleted: true, deletionScheduledAt: true } });
    if (user.isDeleted || !user.deletionScheduledAt) return { kind: "NONE" };
    if (user.deletionScheduledAt.getTime() <= now.getTime()) return { kind: "EXPIRED" };
    const scheduledFor = user.deletionScheduledAt;

    await tx.user.update({ where: { id: input.userId }, data: { deletionRequestedAt: null, deletionScheduledAt: null } });
    const restored = await restoreOwnedChannelsInTx(ctx, tx, { userId: input.userId, now });
    await recordAuditEvent(ctx, {
      action: "USER_ACCOUNT_DELETION_CANCELLED",
      targetType: "User",
      targetId: input.userId,
      metadata: { scheduledFor: scheduledFor.toISOString(), channelsRestored: restored.length },
    }, tx);
    return { kind: "RESTORED", channelsRestored: restored.length };
  });
}
