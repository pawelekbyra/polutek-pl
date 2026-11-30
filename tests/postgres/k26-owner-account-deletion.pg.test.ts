/**
 * K26 / DP02 on a real Postgres: a channel owner's account deletion hides the channel at once, signing in during the
 * 30-day grace period restores account and channel exactly as they were, and after the period the cron purges the
 * channel (videos through the existing STORAGE_CLEANUP job, tombstone Creator, payments kept) and then deletes the
 * account. Also: dry run changes nothing, every step is idempotent, other channels and the main channel are untouched.
 *
 *   DATABASE_URL=postgresql://... npx vitest run --config vitest.postgres.config.ts tests/postgres/k26-owner-account-deletion.pg.test.ts
 */
import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ scheduled: vi.fn().mockResolvedValue(undefined), deleted: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@/lib/modules/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/modules/email")>()),
  sendAccountDeletionScheduledEmail: mail.scheduled,
  sendAccountDeletedEmail: mail.deleted,
}));
// The R2 runner is not under test here (no R2 in CI); the job it would run must exist in the database.
vi.mock("@/lib/modules/admin-content", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/modules/admin-content")>()),
  kickStorageCleanup: vi.fn(),
}));

import { createAppContext } from "@/lib/modules/shared/app-context";
import {
  cancelScheduledAccountDeletion,
  purgeExpiredDeletions,
  scheduleOwnerAccountDeletion,
} from "@/lib/modules/account-lifecycle";
import { restoreChannel } from "@/lib/modules/channel";

const prisma = new PrismaClient();
const RUN = `pg-k26-${Date.now().toString(36)}`;
const DAY = 24 * 60 * 60 * 1000;
const MAIN_KEY = "main_channel_id";

let clock = new Date();
const sys = () => createAppContext({ actor: { type: "system", reason: "pg-k26" }, prisma, now: () => clock });

const ids = {
  owner: `${RUN}-owner`,
  viewer: `${RUN}-viewer`,
  editor: `${RUN}-editor`,
  other: `${RUN}-other`,
  mainOwner: `${RUN}-main-owner`,
  plain: `${RUN}-plain`,
  channel: "",
  otherChannel: "",
  mainChannel: "",
  video: "",
  otherVideo: "",
  payment: "",
};
let previousMain: string | null = null;

beforeAll(async () => {
  previousMain = (await prisma.appSetting.findUnique({ where: { key: MAIN_KEY } }))?.value ?? null;
  for (const id of [ids.owner, ids.viewer, ids.editor, ids.other, ids.mainOwner, ids.plain]) {
    await prisma.user.create({ data: { id, email: `${id}@example.test`, name: id, emailVerified: true } });
  }
  const channel = await prisma.creator.create({
    data: {
      userId: ids.owner, slug: `${RUN}-chan`, handle: `${RUN}-chan`, name: "Kanał K26", bio: "o mnie",
      publicContactEmail: "kontakt@example.test", links: [{ title: "x", url: "https://example.test" }],
      status: "SUSPENDED", statusReason: "MODERATION", statusDecisionId: `${RUN}-decision`,
    },
  });
  ids.channel = channel.id;
  await prisma.channelMember.createMany({
    data: [
      { channelId: channel.id, userId: ids.owner, role: "OWNER", acceptedAt: new Date() },
      { channelId: channel.id, userId: ids.editor, role: "EDITOR", acceptedAt: new Date() },
    ],
  });
  await prisma.channelQuota.create({ data: { channelId: channel.id, maxStorageBytes: BigInt(1), maxUploadBytes: BigInt(1), maxVideoSeconds: 1, maxUploadsPerDay: 1, maxQueuedJobs: 1 } });
  await prisma.subscription.create({ data: { userId: ids.viewer, creatorId: channel.id } });
  const video = await prisma.video.create({ data: { creatorId: channel.id, title: "K26 film", slug: `${RUN}-video`, thumbnailUrl: "/logo.png", status: "PUBLISHED" } });
  ids.video = video.id;
  await prisma.videoAsset.create({
    data: { videoId: video.id, provider: "SELF_HLS", objectKey: `videos/${video.id}/v1`, bucket: "k26-test", mimeType: "application/x-mpegURL", processingState: "READY", isPrimary: true },
  });
  await prisma.videoOriginal.create({ data: { videoId: video.id, bucket: "k26-test", objectKey: `originals/${video.id}/source.mp4`, version: 1, status: "READY" } });
  await prisma.comment.create({ data: { authorId: ids.viewer, videoId: video.id, text: "komentarz widza" } });
  ids.payment = (await prisma.payment.create({ data: { userId: ids.viewer, creatorId: channel.id, amountMinor: 1000, currency: "PLN", status: "SUCCEEDED" } })).id;

  const other = await prisma.creator.create({ data: { userId: ids.other, slug: `${RUN}-other`, name: "Inny kanał" } });
  ids.otherChannel = other.id;
  ids.otherVideo = (await prisma.video.create({ data: { creatorId: other.id, title: "cudzy", slug: `${RUN}-other-video`, thumbnailUrl: "/logo.png" } })).id;
  // The owner is also an editor of someone else's channel: that membership ends with the account.
  await prisma.channelMember.create({ data: { channelId: other.id, userId: ids.owner, role: "EDITOR", acceptedAt: new Date() } });

  const main = await prisma.creator.create({ data: { userId: ids.mainOwner, slug: `${RUN}-main`, name: "Główny" } });
  ids.mainChannel = main.id;
  await prisma.appSetting.upsert({ where: { key: MAIN_KEY }, create: { key: MAIN_KEY, value: main.id }, update: { value: main.id } });

  await prisma.session.create({ data: { id: `${RUN}-s1`, token: `${RUN}-t1`, userId: ids.owner, expiresAt: new Date(Date.now() + DAY) } });
});

afterAll(async () => {
  if (previousMain === null) await prisma.appSetting.deleteMany({ where: { key: MAIN_KEY } });
  else await prisma.appSetting.update({ where: { key: MAIN_KEY }, data: { value: previousMain } });
  const channelIds = [ids.channel, ids.otherChannel, ids.mainChannel].filter(Boolean);
  await prisma.durableJob.deleteMany({ where: { dedupeKey: { in: [ids.video, ids.otherVideo] } } });
  await prisma.payment.deleteMany({ where: { id: ids.payment } });
  await prisma.comment.deleteMany({ where: { videoId: { in: [ids.video, ids.otherVideo] } } });
  await prisma.video.deleteMany({ where: { creatorId: { in: channelIds } } });
  await prisma.channelMember.deleteMany({ where: { channelId: { in: channelIds } } });
  await prisma.channelQuota.deleteMany({ where: { channelId: { in: channelIds } } });
  await prisma.subscription.deleteMany({ where: { creatorId: { in: channelIds } } });
  await prisma.creator.deleteMany({ where: { id: { in: channelIds } } });
  await prisma.resendContactRemoval.deleteMany({ where: { email: { startsWith: RUN } } });
  // AuditLog rows are tamper-resistant (no DELETE of young rows); they are unique per run.
  await prisma.user.deleteMany({ where: { id: { startsWith: RUN } } });
  await prisma.$disconnect();
});

describe("K26: channel owner account deletion with a 30-day grace period", () => {
  it("an account without a channel is not scheduled (deleted at once by the caller)", async () => {
    expect(await scheduleOwnerAccountDeletion(sys(), { userId: ids.plain })).toEqual({ kind: "NOT_A_CHANNEL_OWNER" });
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.plain } })).deletionScheduledAt).toBeNull();
  });

  it("the owner of the main channel is refused", async () => {
    expect(await scheduleOwnerAccountDeletion(sys(), { userId: ids.mainOwner })).toEqual({ kind: "MAIN_CHANNEL_OWNER" });
  });

  it("hides the channel at once, signs out, keeps the account restorable, mails the date", async () => {
    clock = new Date();
    const result = await scheduleOwnerAccountDeletion(sys(), { userId: ids.owner });
    expect(result).toMatchObject({ kind: "SCHEDULED", channelsHidden: 1, alreadyScheduled: false });
    const deleteAfter = (result as { deleteAfter: Date }).deleteAfter;
    expect(deleteAfter.getTime() - clock.getTime()).toBe(30 * DAY);

    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids.owner } });
    expect(user).toMatchObject({ isDeleted: false, email: `${ids.owner}@example.test` });
    expect(user.deletionScheduledAt?.getTime()).toBe(deleteAfter.getTime());
    expect(await prisma.session.count({ where: { userId: ids.owner } })).toBe(0);

    const channel = await prisma.creator.findUniqueOrThrow({ where: { id: ids.channel } });
    expect(channel).toMatchObject({ status: "DELETED", statusReason: "OWNER_ACCOUNT_DELETED", statusDecisionId: null });
    expect(channel.deleteAfter?.getTime()).toBe(deleteAfter.getTime());
    expect(channel.ownerDeletionSnapshot).toMatchObject({ status: "SUSPENDED", statusReason: "MODERATION", statusDecisionId: `${RUN}-decision` });
    // Nothing is purged during the grace period.
    expect(await prisma.video.count({ where: { creatorId: ids.channel } })).toBe(1);
    expect(mail.scheduled).toHaveBeenCalledTimes(1);
    expect(await prisma.auditLog.count({ where: { action: "USER_ACCOUNT_DELETION_SCHEDULED", targetId: ids.owner } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "CHANNEL_HIDDEN_OWNER_ACCOUNT_DELETED", targetId: ids.channel } })).toBe(1);
  });

  it("a repeated request is idempotent: same date, no second mail or audit row", async () => {
    const before = await prisma.user.findUniqueOrThrow({ where: { id: ids.owner } });
    const again = await scheduleOwnerAccountDeletion(sys(), { userId: ids.owner });
    expect(again).toMatchObject({ kind: "SCHEDULED", alreadyScheduled: true, channelsHidden: 0 });
    expect((again as { deleteAfter: Date }).deleteAfter.getTime()).toBe(before.deletionScheduledAt!.getTime());
    expect(mail.scheduled).toHaveBeenCalledTimes(1);
    expect(await prisma.auditLog.count({ where: { action: "USER_ACCOUNT_DELETION_SCHEDULED", targetId: ids.owner } })).toBe(1);
  });

  it("the channel cannot be restored on its own (only with the account)", async () => {
    const ctx = createAppContext({ actor: { type: "admin", userId: ids.mainOwner }, prisma });
    const result = await restoreChannel(ctx, ids.channel);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ code: "CHANNEL_OWNER_ACCOUNT_DELETED" });
  });

  it("signing in during the grace period restores the account and the channel exactly as it was", async () => {
    clock = new Date(Date.now() + 29 * DAY);
    expect(await cancelScheduledAccountDeletion(sys(), { userId: ids.owner })).toEqual({ kind: "RESTORED", channelsRestored: 1 });
    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids.owner } });
    expect(user.deletionScheduledAt).toBeNull();
    const channel = await prisma.creator.findUniqueOrThrow({ where: { id: ids.channel } });
    // A suspended channel comes back suspended, with its decision id (appeal fencing keeps working).
    expect(channel).toMatchObject({ status: "SUSPENDED", statusReason: "MODERATION", statusDecisionId: `${RUN}-decision`, deletedAt: null, deleteAfter: null, ownerDeletionSnapshot: null });
    expect(await cancelScheduledAccountDeletion(sys(), { userId: ids.owner })).toEqual({ kind: "NONE" });
  });

  it("dry run after the period only counts; signing in after the period is refused", async () => {
    clock = new Date();
    await scheduleOwnerAccountDeletion(sys(), { userId: ids.owner });
    clock = new Date(Date.now() + 31 * DAY);
    const dry = await purgeExpiredDeletions({ dryRun: true }, sys());
    expect(dry.ok).toBe(true);
    if (!dry.ok) return;
    expect(dry.data.dryRun).toBe(true);
    expect(dry.data.channels.candidates).toBeGreaterThanOrEqual(1);
    expect(dry.data.channels.ids).toContain(ids.channel);
    expect(dry.data.accounts.candidates).toBeGreaterThanOrEqual(1);
    expect(dry.data.channels.purged + dry.data.accounts.deleted).toBe(0);
    expect(await prisma.video.count({ where: { creatorId: ids.channel } })).toBe(1);
    expect((await prisma.creator.findUniqueOrThrow({ where: { id: ids.channel } })).purgedAt).toBeNull();

    expect(await cancelScheduledAccountDeletion(sys(), { userId: ids.owner })).toEqual({ kind: "EXPIRED" });
  });

  it("only the cron may purge", async () => {
    const ctx = createAppContext({ actor: { type: "admin", userId: ids.mainOwner }, prisma, now: () => clock });
    const result = await purgeExpiredDeletions({}, ctx);
    expect(result.ok).toBe(false);
  });

  it("after the period: videos go through STORAGE_CLEANUP, the channel becomes a tombstone, payments stay, the account is deleted", async () => {
    const result = await purgeExpiredDeletions({}, sys());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.channels.purged).toBeGreaterThanOrEqual(1);
    expect(result.data.accounts.deleted).toBeGreaterThanOrEqual(1);

    expect(await prisma.video.count({ where: { id: ids.video } })).toBe(0);
    const job = await prisma.durableJob.findUniqueOrThrow({ where: { kind_dedupeKey: { kind: "STORAGE_CLEANUP", dedupeKey: ids.video } } });
    expect(job.status).toBe("PENDING");
    expect(job.payload).toMatchObject({ videoId: ids.video, snapshot: { assetKeys: [`videos/${ids.video}/v1`], originals: [expect.objectContaining({ objectKey: `originals/${ids.video}/source.mp4` })] } });

    const channel = await prisma.creator.findUniqueOrThrow({ where: { id: ids.channel } });
    expect(channel).toMatchObject({
      status: "DELETED", name: "Usunięty kanał", slug: `deleted-${ids.channel}`, handle: null, bio: null,
      publicContactEmail: null, links: null, ownerDeletionSnapshot: null, subscribersCount: 0,
    });
    expect(channel.purgedAt).not.toBeNull();
    expect(await prisma.channelMember.count({ where: { channelId: ids.channel } })).toBe(0);
    expect(await prisma.channelQuota.count({ where: { channelId: ids.channel } })).toBe(0);
    expect(await prisma.subscription.count({ where: { creatorId: ids.channel } })).toBe(0);
    // Payments are never deleted: the row stays, pointing at the tombstone.
    expect(await prisma.payment.findUniqueOrThrow({ where: { id: ids.payment } })).toMatchObject({ creatorId: ids.channel, amountMinor: 1000 });

    const user = await prisma.user.findUniqueOrThrow({ where: { id: ids.owner } });
    expect(user.isDeleted).toBe(true);
    expect(user.email).toMatch(/^deleted_.*@deleted\.invalid$/);
    expect(mail.deleted).toHaveBeenCalledWith(`${ids.owner}@example.test`, expect.any(String));
    // Someone else's channel and video stay; only the owner's membership there ended.
    expect(await prisma.video.count({ where: { id: ids.otherVideo } })).toBe(1);
    expect((await prisma.creator.findUniqueOrThrow({ where: { id: ids.otherChannel } })).status).toBe("ACTIVE");
    expect(await prisma.channelMember.count({ where: { channelId: ids.otherChannel, userId: ids.owner } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { action: "CHANNEL_PURGED", targetId: ids.channel } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "VIDEO_DELETED", targetId: ids.video } })).toBe(1);
  });

  it("a second run finds nothing of ours and changes nothing", async () => {
    const result = await purgeExpiredDeletions({}, sys());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.data.channels.ids).not.toContain(ids.channel);
    expect(await prisma.auditLog.count({ where: { action: "CHANNEL_PURGED", targetId: ids.channel } })).toBe(1);
    expect((await prisma.creator.findUniqueOrThrow({ where: { id: ids.mainChannel } })).purgedAt).toBeNull();
  });

  it("a channel its owner deleted in Studio is purged after its own date; before it, it is left alone", async () => {
    const studio = await prisma.creator.create({
      data: { userId: ids.other, slug: `${RUN}-studio`, name: "Studio", status: "DELETED", statusReason: "OWNER_DELETED", deletedAt: new Date(), deleteAfter: new Date(Date.now() + 10 * DAY) },
    });
    clock = new Date(Date.now() + 5 * DAY);
    let result = await purgeExpiredDeletions({}, sys());
    expect(result.ok && result.data.channels.ids.includes(studio.id)).toBe(false);
    expect((await prisma.creator.findUniqueOrThrow({ where: { id: studio.id } })).purgedAt).toBeNull();

    clock = new Date(Date.now() + 11 * DAY);
    result = await purgeExpiredDeletions({}, sys());
    expect(result.ok).toBe(true);
    const purged = await prisma.creator.findUniqueOrThrow({ where: { id: studio.id } });
    expect(purged.purgedAt).not.toBeNull();
    expect(purged.slug).toBe(`deleted-${studio.id}`);
    // The account of a Studio deletion is untouched.
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.other } })).isDeleted).toBe(false);
    await prisma.creator.delete({ where: { id: studio.id } });
  });
});
