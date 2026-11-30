import { Prisma, type ChannelStatus } from "@prisma/client";
import type { AppContext } from "@/lib/modules/shared/app-context";
import type { WriteTx } from "@/lib/modules/shared/db";
import { recordAuditEvent } from "@/lib/modules/audit";
import { MAIN_CHANNEL_SETTING_KEY } from "../domain/main-channel-setting";

/**
 * Channels of an account that is being deleted (DP02, K26): hidden at once, put back exactly as they were when the
 * owner restores the account during the grace period, purged after it (lib/modules/account-lifecycle).
 *
 * Hiding keeps the moderation state: the status fields from before go into `Creator.ownerDeletionSnapshot`, so a
 * suspended channel comes back suspended (deleting and restoring the account is never a way around a decision).
 * The platform's main channel is never touched here; callers refuse to delete its owner first.
 */
export const OWNER_ACCOUNT_DELETED_REASON = "OWNER_ACCOUNT_DELETED";

export type OwnerDeletionSnapshot = {
  status: ChannelStatus;
  statusReason: string | null;
  statusDecisionId: string | null;
  statusChangedAt: string | null;
  statusChangedById: string | null;
};

const CHANNEL_STATUSES: readonly string[] = ["PENDING_REVIEW", "ACTIVE", "LIMITED", "SUSPENDED", "BANNED", "DELETED"];

export function parseOwnerDeletionSnapshot(value: unknown): OwnerDeletionSnapshot | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (typeof v.status !== "string" || !CHANNEL_STATUSES.includes(v.status) || v.status === "DELETED") return null;
  const str = (x: unknown) => (typeof x === "string" ? x : null);
  const changedAt = str(v.statusChangedAt);
  return {
    status: v.status as ChannelStatus,
    statusReason: str(v.statusReason),
    statusDecisionId: str(v.statusDecisionId),
    statusChangedAt: changedAt && !Number.isNaN(Date.parse(changedAt)) ? changedAt : null,
    statusChangedById: str(v.statusChangedById),
  };
}

async function mainChannelIdIn(tx: WriteTx): Promise<string | null> {
  const setting = await tx.appSetting.findUnique({ where: { key: MAIN_CHANNEL_SETTING_KEY }, select: { value: true } });
  return setting?.value?.trim() || null;
}

/** Does this account own the platform's main channel? Its owner cannot be deleted (transfer the channel first). */
export async function ownsMainChannel(db: WriteTx | AppContext["prisma"], userId: string): Promise<boolean> {
  const setting = await db.appSetting.findUnique({ where: { key: MAIN_CHANNEL_SETTING_KEY }, select: { value: true } });
  const mainId = setting?.value?.trim();
  if (!mainId) return false;
  const main = await db.creator.findUnique({ where: { id: mainId }, select: { userId: true } });
  return main?.userId === userId;
}

/** Channels of this owner that are not purged yet (any status), the main channel excluded. */
export async function countUnpurgedOwnedChannels(db: WriteTx | AppContext["prisma"], userId: string): Promise<number> {
  const setting = await db.appSetting.findUnique({ where: { key: MAIN_CHANNEL_SETTING_KEY }, select: { value: true } });
  const mainId = setting?.value?.trim() || null;
  return db.creator.count({ where: { userId, purgedAt: null, ...(mainId ? { id: { not: mainId } } : {}) } });
}

/**
 * Inside the deletion transaction: every channel the account owns that is not deleted yet becomes DELETED
 * (reason OWNER_ACCOUNT_DELETED, `deleteAfter` = end of the grace period), its previous status saved in the snapshot.
 * A channel already deleted (by its owner or by staff) keeps its own state; a staff deletion without a date gets
 * `deleteAfter`, so it goes with the account. Locks the rows; idempotent. Returns the ids it hid.
 */
export async function hideOwnedChannelsInTx(
  ctx: AppContext,
  tx: WriteTx,
  input: { userId: string; deleteAfter: Date; now: Date },
): Promise<string[]> {
  const mainId = await mainChannelIdIn(tx);
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Creator" WHERE "userId" = ${input.userId} AND "purgedAt" IS NULL ORDER BY "createdAt" FOR UPDATE`;
  const hidden: string[] = [];
  for (const { id } of rows) {
    if (id === mainId) continue;
    const channel = await tx.creator.findUniqueOrThrow({
      where: { id },
      select: { status: true, statusReason: true, statusDecisionId: true, statusChangedAt: true, statusChangedById: true, deleteAfter: true },
    });
    if (channel.status === "DELETED") {
      if (!channel.deleteAfter) {
        await tx.creator.update({ where: { id }, data: { deleteAfter: input.deleteAfter } });
        await recordAuditEvent(ctx, {
          action: "CHANNEL_PURGE_SCHEDULED",
          targetType: "Creator",
          targetId: id,
          channelId: id,
          metadata: { reason: OWNER_ACCOUNT_DELETED_REASON, deleteAfter: input.deleteAfter.toISOString() },
        }, tx);
      }
      continue;
    }
    const snapshot: OwnerDeletionSnapshot = {
      status: channel.status,
      statusReason: channel.statusReason,
      statusDecisionId: channel.statusDecisionId,
      statusChangedAt: channel.statusChangedAt ? channel.statusChangedAt.toISOString() : null,
      statusChangedById: channel.statusChangedById,
    };
    await tx.creator.update({
      where: { id },
      data: {
        status: "DELETED",
        statusReason: OWNER_ACCOUNT_DELETED_REASON,
        statusChangedAt: input.now,
        statusChangedById: null,
        statusDecisionId: null,
        deletedAt: input.now,
        deleteAfter: input.deleteAfter,
        ownerDeletionSnapshot: snapshot as unknown as Prisma.InputJsonValue,
      },
    });
    await recordAuditEvent(ctx, {
      action: "CHANNEL_HIDDEN_OWNER_ACCOUNT_DELETED",
      targetType: "Creator",
      targetId: id,
      channelId: id,
      metadata: { previousStatus: channel.status, deleteAfter: input.deleteAfter.toISOString() },
    }, tx);
    hidden.push(id);
  }
  return hidden;
}

/**
 * Inside the restore transaction: channels hidden by `hideOwnedChannelsInTx` and still in that state get their
 * previous status back. A channel whose state staff changed meanwhile, or that was purged, is left alone.
 */
export async function restoreOwnedChannelsInTx(ctx: AppContext, tx: WriteTx, input: { userId: string; now: Date }): Promise<string[]> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Creator"
    WHERE "userId" = ${input.userId} AND "purgedAt" IS NULL AND "status" = 'DELETED' AND "statusReason" = ${OWNER_ACCOUNT_DELETED_REASON}
    ORDER BY "createdAt" FOR UPDATE`;
  const restored: string[] = [];
  for (const { id } of rows) {
    const row = await tx.creator.findUniqueOrThrow({ where: { id }, select: { ownerDeletionSnapshot: true } });
    const snapshot = parseOwnerDeletionSnapshot(row.ownerDeletionSnapshot);
    if (!snapshot) continue;
    await tx.creator.update({
      where: { id },
      data: {
        status: snapshot.status,
        statusReason: snapshot.statusReason,
        statusDecisionId: snapshot.statusDecisionId,
        statusChangedAt: snapshot.statusChangedAt ? new Date(snapshot.statusChangedAt) : input.now,
        statusChangedById: snapshot.statusChangedById,
        deletedAt: null,
        deleteAfter: null,
        ownerDeletionSnapshot: Prisma.DbNull,
      },
    });
    await recordAuditEvent(ctx, {
      action: "CHANNEL_RESTORED",
      targetType: "Creator",
      targetId: id,
      channelId: id,
      metadata: { reason: "OWNER_ACCOUNT_RESTORED", status: snapshot.status },
    }, tx);
    restored.push(id);
  }
  return restored;
}
