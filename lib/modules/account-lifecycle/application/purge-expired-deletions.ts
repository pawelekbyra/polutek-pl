import { Prisma } from "@prisma/client";
import type { AppContext } from "@/lib/modules/shared/app-context";
import type { WriteTx } from "@/lib/modules/shared/db";
import { AppError } from "@/lib/modules/shared/app-error";
import { fail, ok, type UseCaseResult } from "@/lib/modules/shared/result";
import { recordAuditEvent } from "@/lib/modules/audit";
import { MAIN_CHANNEL_SETTING_KEY, OWNER_ACCOUNT_DELETED_REASON } from "@/lib/modules/channel";
import { clearReadyVisibility, removePublicThumbnailCopy } from "@/lib/modules/video";
import { enqueueStorageCleanupInTx, kickStorageCleanup, subtitleCleanupKeys } from "@/lib/modules/admin-content";
import { translationSubtitleUrls } from "@/lib/modules/translations";
import { AccountDeletionCleanupUseCase } from "@/lib/modules/users";
import { createScopedLogger } from "@/lib/logger";

const logger = createScopedLogger("PurgeExpiredDeletions");

/**
 * Daily cron (DP02, K26): what was deleted with a grace period goes for good once the period is over.
 *
 * 1. Channels: DELETED with `deleteAfter` in the past and not purged yet (deleted by the owner in Studio, or hidden
 *    because the owner's account is being deleted). Each video is deleted the same way as from the panel: what it owns
 *    in R2 (HLS outputs, originals, subtitle files) is written as a durable STORAGE_CLEANUP job IN THE SAME
 *    TRANSACTION that deletes the row, and that existing job removes the objects (no other R2 path here). Then the
 *    channel's members, handles, banner, quota, viewer bans, subscriptions, playlists and notifications go, and the
 *    Creator row becomes an anonymous tombstone (`purgedAt`): payments, orders and the ledger point at it and are
 *    never deleted. Videos with orders or entitlements (sales, off on this platform) are kept and counted.
 * 2. Accounts: a channel owner's scheduled deletion whose date has passed. Their remaining channels are purged first;
 *    only then the regular AccountDeletionCleanupUseCase runs (anonymized tombstone, payments kept).
 *
 * Moderation records (strikes, decisions, reports, appeals) and the audit log stay (legal retention). Never the
 * platform's main channel. Every step re-checks the state under a row lock and is safe to repeat: a run cut short
 * (batch limit, crash, R2 outage) is continued by the next one. `dryRun` only counts.
 */
export const PURGE_CHANNEL_BATCH = 10;
export const PURGE_VIDEO_BATCH = 50;
export const PURGE_ACCOUNT_BATCH = 20;
const PURGED_CHANNEL_NAME = "Usunięty kanał";

export interface PurgeExpiredDeletionsResult {
  dryRun: boolean;
  channels: {
    /** All channels due now (not only this run's batch). */
    candidates: number;
    purged: number;
    /** More videos left than one run deletes; the next run continues. */
    incomplete: number;
    skipped: number;
    failed: number;
    videosDeleted: number;
    videosRetained: number;
    /** Ids of this run's batch (channel ids are public; no personal data). */
    ids: string[];
  };
  accounts: {
    candidates: number;
    deleted: number;
    /** A channel of the account is not purged completely yet; the next run continues. */
    waiting: number;
    skipped: number;
    failed: number;
  };
}

type PurgeMode = { kind: "expired" } | { kind: "owner"; ownerUserId: string };
type ChannelPurgeOutcome = { state: "PURGED" | "INCOMPLETE" | "SKIPPED"; videosDeleted: number; videosRetained: number };

class ChannelStateChangedError extends Error {}

async function mainChannelId(db: AppContext["prisma"] | WriteTx): Promise<string | null> {
  const setting = await db.appSetting.findUnique({ where: { key: MAIN_CHANNEL_SETTING_KEY }, select: { value: true } });
  return setting?.value?.trim() || null;
}

/** Locks the channel row and says whether this purge may still touch it. */
async function lockPurgeable(tx: WriteTx, channelId: string, mode: PurgeMode, now: Date): Promise<boolean> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`SELECT "id" FROM "Creator" WHERE "id" = ${channelId} FOR UPDATE`;
  if (rows.length !== 1) return false;
  if ((await mainChannelId(tx)) === channelId) return false;
  const channel = await tx.creator.findUniqueOrThrow({
    where: { id: channelId },
    select: { userId: true, status: true, deleteAfter: true, purgedAt: true },
  });
  if (channel.purgedAt) return false;
  if (mode.kind === "owner") return channel.userId === mode.ownerUserId;
  return channel.status === "DELETED" && channel.deleteAfter !== null && channel.deleteAfter.getTime() <= now.getTime();
}

const UNSOLD = { orders: { none: {} }, entitlements: { none: {} } } satisfies Prisma.VideoWhereInput;

async function purgeChannel(ctx: AppContext, channelId: string, mode: PurgeMode): Promise<ChannelPurgeOutcome> {
  const now = ctx.now();
  const outcome: ChannelPurgeOutcome = { state: "SKIPPED", videosDeleted: 0, videosRetained: 0 };

  // An account's channel that was never hidden (e.g. staff changed its status meanwhile) is hidden first.
  if (mode.kind === "owner") {
    const hidden = await ctx.db.writeTransaction(async (tx) => {
      if (!(await lockPurgeable(tx, channelId, mode, now))) return false;
      const channel = await tx.creator.findUniqueOrThrow({ where: { id: channelId }, select: { status: true } });
      if (channel.status !== "DELETED") {
        await tx.creator.update({
          where: { id: channelId },
          data: { status: "DELETED", statusReason: OWNER_ACCOUNT_DELETED_REASON, statusChangedAt: now, statusChangedById: null, statusDecisionId: null, deletedAt: now, deleteAfter: now },
        });
        await recordAuditEvent(ctx, {
          action: "CHANNEL_HIDDEN_OWNER_ACCOUNT_DELETED",
          targetType: "Creator",
          targetId: channelId,
          channelId,
          metadata: { previousStatus: channel.status, deleteAfter: now.toISOString() },
        }, tx);
      }
      return true;
    });
    if (!hidden) return outcome;
  }

  const videos = await ctx.prisma.video.findMany({
    where: { creatorId: channelId, ...UNSOLD },
    select: { id: true, thumbnailPublicUrl: true, subtitleUrlPl: true, subtitleUrlEn: true },
    orderBy: { createdAt: "asc" },
    take: PURGE_VIDEO_BATCH,
  });
  for (const video of videos) {
    const translations = await translationSubtitleUrls(video.id, ctx).catch(() => [] as string[]);
    const { publicKeys, captionKeys } = subtitleCleanupKeys(video.id, [video.subtitleUrlPl, video.subtitleUrlEn, ...translations]);
    try {
      const deleted = await ctx.db.writeTransaction(async (tx) => {
        if (!(await lockPurgeable(tx, channelId, mode, now))) throw new ChannelStateChangedError();
        const still = await tx.video.findFirst({ where: { id: video.id, creatorId: channelId }, select: { id: true, title: true, slug: true } });
        if (!still) return false;
        await enqueueStorageCleanupInTx(tx, video.id, publicKeys, captionKeys);
        await tx.video.delete({ where: { id: video.id } });
        await recordAuditEvent(ctx, {
          action: "VIDEO_DELETED",
          targetType: "Video",
          targetId: video.id,
          channelId,
          metadata: { reason: "CHANNEL_PURGE", slug: still.slug },
        }, tx);
        return true;
      });
      if (deleted) outcome.videosDeleted += 1;
    } catch (error) {
      if (error instanceof ChannelStateChangedError) return outcome;
      throw error;
    }
    await removePublicThumbnailCopy(video.thumbnailPublicUrl, ctx);
    await clearReadyVisibility(video.id, ctx);
  }

  if ((await ctx.prisma.video.count({ where: { creatorId: channelId, ...UNSOLD } })) > 0) {
    outcome.state = "INCOMPLETE";
    return outcome;
  }
  outcome.videosRetained = await ctx.prisma.video.count({ where: { creatorId: channelId } });

  const purged = await ctx.db.writeTransaction(async (tx) => {
    if (!(await lockPurgeable(tx, channelId, mode, now))) return false;
    const members = await tx.channelMember.deleteMany({ where: { channelId } });
    const handles = await tx.channelHandleHistory.deleteMany({ where: { channelId } });
    const subscriptions = await tx.subscription.deleteMany({ where: { creatorId: channelId } });
    const playlists = await tx.playlist.deleteMany({ where: { channelId } });
    const notifications = await tx.notification.deleteMany({ where: { channelId } });
    await tx.channelBanner.deleteMany({ where: { channelId } });
    await tx.channelQuota.deleteMany({ where: { channelId } });
    await tx.channelBan.deleteMany({ where: { channelId } });
    await tx.subscriberSnapshot.deleteMany({ where: { channelId } });
    await tx.creator.update({
      where: { id: channelId },
      data: {
        status: "DELETED",
        name: PURGED_CHANNEL_NAME,
        slug: `deleted-${channelId}`,
        handle: null,
        bio: null,
        links: Prisma.DbNull,
        publicContactEmail: null,
        avatarUrl: null,
        bannerUpdatedAt: null,
        defaultThumbnailUrl: null,
        country: null,
        language: null,
        isVerified: false,
        subscribersCount: 0,
        displaySubscribersCount: null,
        ownerDeletionSnapshot: Prisma.DbNull,
        purgedAt: now,
      },
    });
    await recordAuditEvent(ctx, {
      action: "CHANNEL_PURGED",
      targetType: "Creator",
      targetId: channelId,
      channelId,
      metadata: {
        mode: mode.kind,
        videosDeletedThisRun: outcome.videosDeleted,
        videosRetained: outcome.videosRetained,
        membersRemoved: members.count,
        handlesReleased: handles.count,
        subscriptionsRemoved: subscriptions.count,
        playlistsRemoved: playlists.count,
        notificationsRemoved: notifications.count,
      },
    }, tx);
    return true;
  });
  outcome.state = purged ? "PURGED" : "SKIPPED";
  return outcome;
}

function emptyResult(dryRun: boolean): PurgeExpiredDeletionsResult {
  return {
    dryRun,
    channels: { candidates: 0, purged: 0, incomplete: 0, skipped: 0, failed: 0, videosDeleted: 0, videosRetained: 0, ids: [] },
    accounts: { candidates: 0, deleted: 0, waiting: 0, skipped: 0, failed: 0 },
  };
}

function addOutcome(result: PurgeExpiredDeletionsResult, outcome: ChannelPurgeOutcome) {
  result.channels.videosDeleted += outcome.videosDeleted;
  result.channels.videosRetained += outcome.videosRetained;
  if (outcome.state === "PURGED") result.channels.purged += 1;
  else if (outcome.state === "INCOMPLETE") result.channels.incomplete += 1;
  else result.channels.skipped += 1;
}

export async function purgeExpiredDeletions(
  input: { dryRun?: boolean },
  ctx: AppContext,
): Promise<UseCaseResult<PurgeExpiredDeletionsResult, AppError>> {
  // No per-resource authorization here: only the cron (system actor) may run it.
  if (ctx.actor.type !== "system") return fail(new AppError("Forbidden", 403, "FORBIDDEN"));
  const dryRun = Boolean(input.dryRun);
  const now = ctx.now();
  const result = emptyResult(dryRun);
  try {
    const mainId = await mainChannelId(ctx.prisma);
    const channelWhere: Prisma.CreatorWhereInput = {
      status: "DELETED",
      deleteAfter: { lte: now },
      purgedAt: null,
      ...(mainId ? { id: { not: mainId } } : {}),
    };
    const accountWhere: Prisma.UserWhereInput = { isDeleted: false, deletionScheduledAt: { lte: now } };
    const [channelCount, accountCount, channels] = await Promise.all([
      ctx.prisma.creator.count({ where: channelWhere }),
      ctx.prisma.user.count({ where: accountWhere }),
      ctx.prisma.creator.findMany({ where: channelWhere, select: { id: true }, orderBy: { deleteAfter: "asc" }, take: PURGE_CHANNEL_BATCH }),
    ]);
    result.channels.candidates = channelCount;
    result.accounts.candidates = accountCount;
    result.channels.ids = channels.map((c) => c.id);
    if (dryRun) return ok(result);

    for (const { id } of channels) {
      try {
        addOutcome(result, await purgeChannel(ctx, id, { kind: "expired" }));
      } catch (error) {
        result.channels.failed += 1;
        logger.error("Channel purge failed (the next run retries)", { channelId: id, error: error instanceof Error ? error.message : String(error) });
      }
    }

    const accounts = await ctx.prisma.user.findMany({ where: accountWhere, select: { id: true }, orderBy: { deletionScheduledAt: "asc" }, take: PURGE_ACCOUNT_BATCH });
    for (const { id: userId } of accounts) {
      try {
        const owned = await ctx.prisma.creator.findMany({
          where: { userId, purgedAt: null, ...(mainId ? { id: { not: mainId } } : {}) },
          select: { id: true },
        });
        if (mainId && (await ctx.prisma.creator.count({ where: { id: mainId, userId } })) > 0) {
          // The main channel never goes with an account; an operator transfers it first.
          result.accounts.skipped += 1;
          logger.warn("Scheduled deletion of the main channel's owner is waiting for a transfer", { userId });
          continue;
        }
        let complete = true;
        for (const channel of owned) {
          const outcome = await purgeChannel(ctx, channel.id, { kind: "owner", ownerUserId: userId });
          addOutcome(result, outcome);
          if (outcome.state !== "PURGED") complete = false;
        }
        if (!complete) {
          result.accounts.waiting += 1;
          continue;
        }
        // Re-read: a sign-in before the date (impossible after it) would have cleared the schedule.
        const user = await ctx.prisma.user.findUnique({ where: { id: userId }, select: { isDeleted: true, deletionScheduledAt: true } });
        if (!user || user.isDeleted || !user.deletionScheduledAt || user.deletionScheduledAt.getTime() > now.getTime()) {
          result.accounts.skipped += 1;
          continue;
        }
        await AccountDeletionCleanupUseCase.execute(ctx, {
          userId,
          source: "APP_ACCOUNT_DELETION",
          reason: "Scheduled account deletion after the grace period (DP02)",
        });
        result.accounts.deleted += 1;
      } catch (error) {
        result.accounts.failed += 1;
        logger.error("Scheduled account deletion failed (the next run retries)", { userId, error: error instanceof Error ? error.message : String(error) });
      }
    }

    if (result.channels.videosDeleted > 0) kickStorageCleanup();
    const attempted = channels.length + accounts.length;
    if (attempted > 0 && result.channels.failed + result.accounts.failed === attempted) {
      return fail(new AppError("Żadne usunięcie po terminie się nie powiodło.", 500, "PURGE_EXPIRED_DELETIONS_FAILED"));
    }
    return ok(result);
  } catch (error) {
    if (error instanceof AppError) return fail(error);
    throw error;
  }
}
