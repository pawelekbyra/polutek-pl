/** K26 / DP02: scheduling, restoring and purging a channel owner's account deletion (unit level; Postgres flow in tests/postgres/k26-*). */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mail = vi.hoisted(() => ({ scheduled: vi.fn() }));
vi.mock("@/lib/modules/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/modules/email")>()),
  sendAccountDeletionScheduledEmail: mail.scheduled,
}));

import { createAppContext } from "@/lib/modules/shared/app-context";
import { parseOwnerDeletionSnapshot } from "@/lib/modules/channel";
import {
  ACCOUNT_DELETION_GRACE_DAYS,
  cancelScheduledAccountDeletion,
  purgeExpiredDeletions,
  scheduleOwnerAccountDeletion,
} from "@/lib/modules/account-lifecycle";

const NOW = new Date("2026-11-30T10:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

type UserRow = { email: string; isDeleted: boolean; language: string; deletionScheduledAt: Date | null };

function fakePrisma(opts: { user: UserRow | null; ownedChannels?: number; mainOwnerId?: string | null; hideRows?: Array<{ id: string }> }) {
  const audits: Array<{ action: string; metadata: unknown }> = [];
  const prisma: any = {
    $queryRaw: vi.fn(async (strings: TemplateStringsArray) => {
      const sql = strings.join("?");
      if (sql.includes('FROM "User"')) return opts.user ? [{ id: "u1" }] : [];
      return opts.hideRows ?? [];
    }),
    user: {
      findUniqueOrThrow: vi.fn(async () => opts.user),
      update: vi.fn(async ({ data }: any) => Object.assign(opts.user!, data)),
    },
    appSetting: { findUnique: vi.fn(async () => (opts.mainOwnerId ? { value: "main" } : null)) },
    creator: {
      findUnique: vi.fn(async () => (opts.mainOwnerId ? { userId: opts.mainOwnerId } : null)),
      count: vi.fn(async () => opts.ownedChannels ?? 0),
      findUniqueOrThrow: vi.fn(async () => ({ status: "ACTIVE", statusReason: null, statusDecisionId: null, statusChangedAt: null, statusChangedById: null, deleteAfter: null })),
      update: vi.fn(async () => ({})),
    },
    session: { deleteMany: vi.fn(async () => ({ count: 3 })) },
    auditLog: { create: vi.fn(async ({ data }: any) => { audits.push({ action: data.action, metadata: data.metadata }); return {}; }) },
  };
  prisma.$transaction = vi.fn((fn: any) => fn(prisma));
  return { prisma, audits };
}

const ctxFor = (prisma: any, now = NOW) => createAppContext({ actor: { type: "system", reason: "unit" }, prisma, now: () => now });

beforeEach(() => {
  vi.clearAllMocks();
  mail.scheduled.mockResolvedValue(undefined);
});

describe("scheduleOwnerAccountDeletion", () => {
  it("leaves an account without channels to the immediate deletion", async () => {
    const { prisma } = fakePrisma({ user: { email: "a@example.test", isDeleted: false, language: "pl", deletionScheduledAt: null }, ownedChannels: 0 });
    expect(await scheduleOwnerAccountDeletion(ctxFor(prisma), { userId: "u1" })).toEqual({ kind: "NOT_A_CHANNEL_OWNER" });
    expect(prisma.session.deleteMany).not.toHaveBeenCalled();
    expect(mail.scheduled).not.toHaveBeenCalled();
  });

  it("refuses the owner of the main channel", async () => {
    const { prisma } = fakePrisma({ user: { email: "a@example.test", isDeleted: false, language: "pl", deletionScheduledAt: null }, ownedChannels: 2, mainOwnerId: "u1" });
    expect(await scheduleOwnerAccountDeletion(ctxFor(prisma), { userId: "u1" })).toEqual({ kind: "MAIN_CHANNEL_OWNER" });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("schedules 30 days ahead, signs out, hides the channels, audits once and mails the date", async () => {
    const user = { email: "a@example.test", isDeleted: false, language: "pl", deletionScheduledAt: null as Date | null };
    const { prisma, audits } = fakePrisma({ user, ownedChannels: 1, hideRows: [{ id: "c1" }] });
    const result = await scheduleOwnerAccountDeletion(ctxFor(prisma), { userId: "u1" });
    const deleteAfter = new Date(NOW.getTime() + ACCOUNT_DELETION_GRACE_DAYS * DAY);
    expect(result).toEqual({ kind: "SCHEDULED", deleteAfter, channelsHidden: 1, alreadyScheduled: false });
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { deletionRequestedAt: NOW, deletionScheduledAt: deleteAfter } });
    expect(prisma.session.deleteMany).toHaveBeenCalledWith({ where: { userId: "u1" } });
    expect(prisma.creator.update).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: "c1" },
      data: expect.objectContaining({ status: "DELETED", statusReason: "OWNER_ACCOUNT_DELETED", deleteAfter, ownerDeletionSnapshot: expect.objectContaining({ status: "ACTIVE" }) }),
    }));
    expect(audits.map((a) => a.action)).toEqual(["CHANNEL_HIDDEN_OWNER_ACCOUNT_DELETED", "USER_ACCOUNT_DELETION_SCHEDULED"]);
    expect(JSON.stringify(audits)).not.toContain("a@example.test");
    expect(mail.scheduled).toHaveBeenCalledWith("a@example.test", deleteAfter, "pl");
  });

  it("a failing e-mail never undoes or blocks the scheduled deletion", async () => {
    mail.scheduled.mockRejectedValue(new Error("smtp down"));
    const { prisma } = fakePrisma({ user: { email: "a@example.test", isDeleted: false, language: "en", deletionScheduledAt: null }, ownedChannels: 1 });
    const result = await scheduleOwnerAccountDeletion(ctxFor(prisma), { userId: "u1" });
    expect(result.kind).toBe("SCHEDULED");
  });

  it("a second request keeps the first date and sends nothing again", async () => {
    const first = new Date(NOW.getTime() + 10 * DAY);
    const { prisma, audits } = fakePrisma({ user: { email: "a@example.test", isDeleted: false, language: "pl", deletionScheduledAt: first }, ownedChannels: 1 });
    const result = await scheduleOwnerAccountDeletion(ctxFor(prisma), { userId: "u1" });
    expect(result).toEqual({ kind: "SCHEDULED", deleteAfter: first, channelsHidden: 0, alreadyScheduled: true });
    expect(prisma.user.update).not.toHaveBeenCalled();
    expect(audits).toHaveLength(0);
    expect(mail.scheduled).not.toHaveBeenCalled();
  });
});

describe("cancelScheduledAccountDeletion", () => {
  it("before the date: clears the schedule and audits", async () => {
    const user = { email: "a@example.test", isDeleted: false, language: "pl", deletionScheduledAt: new Date(NOW.getTime() + DAY) as Date | null };
    const { prisma, audits } = fakePrisma({ user });
    expect(await cancelScheduledAccountDeletion(ctxFor(prisma), { userId: "u1" })).toEqual({ kind: "RESTORED", channelsRestored: 0 });
    expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { deletionRequestedAt: null, deletionScheduledAt: null } });
    expect(audits.map((a) => a.action)).toEqual(["USER_ACCOUNT_DELETION_CANCELLED"]);
  });

  it("at or after the date: refuses (the purge owns it now)", async () => {
    const { prisma } = fakePrisma({ user: { email: "a@example.test", isDeleted: false, language: "pl", deletionScheduledAt: NOW } });
    expect(await cancelScheduledAccountDeletion(ctxFor(prisma), { userId: "u1" })).toEqual({ kind: "EXPIRED" });
    expect(prisma.user.update).not.toHaveBeenCalled();
  });

  it("nothing scheduled or already deleted: no-op", async () => {
    const { prisma } = fakePrisma({ user: { email: "a@example.test", isDeleted: true, language: "pl", deletionScheduledAt: new Date(NOW.getTime() + DAY) } });
    expect(await cancelScheduledAccountDeletion(ctxFor(prisma), { userId: "u1" })).toEqual({ kind: "NONE" });
  });
});

describe("parseOwnerDeletionSnapshot", () => {
  it("accepts a stored snapshot and rejects anything that would not restore a live status", () => {
    expect(parseOwnerDeletionSnapshot({ status: "SUSPENDED", statusReason: "X", statusDecisionId: "d", statusChangedAt: "2026-11-01T00:00:00.000Z", statusChangedById: null }))
      .toEqual({ status: "SUSPENDED", statusReason: "X", statusDecisionId: "d", statusChangedAt: "2026-11-01T00:00:00.000Z", statusChangedById: null });
    expect(parseOwnerDeletionSnapshot({ status: "DELETED" })).toBeNull();
    expect(parseOwnerDeletionSnapshot({ status: "WHATEVER" })).toBeNull();
    expect(parseOwnerDeletionSnapshot(null)).toBeNull();
    expect(parseOwnerDeletionSnapshot([])).toBeNull();
    expect(parseOwnerDeletionSnapshot({ status: "ACTIVE", statusChangedAt: "not a date" })?.statusChangedAt).toBeNull();
  });
});

describe("purgeExpiredDeletions", () => {
  it("refuses every actor but the cron", async () => {
    const ctx = createAppContext({ actor: { type: "admin", userId: "a1" }, prisma: {} as any, now: () => NOW });
    const result = await purgeExpiredDeletions({ dryRun: true }, ctx);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatchObject({ statusCode: 403 });
  });

  it("dry run counts candidates (main channel excluded) and writes nothing", async () => {
    const prisma: any = {
      appSetting: { findUnique: vi.fn(async () => ({ value: "main" })) },
      creator: { count: vi.fn(async () => 2), findMany: vi.fn(async () => [{ id: "c1" }, { id: "c2" }]), update: vi.fn() },
      user: { count: vi.fn(async () => 1), findMany: vi.fn() },
      video: { findMany: vi.fn(), delete: vi.fn() },
      $transaction: vi.fn(),
    };
    const result = await purgeExpiredDeletions({ dryRun: true }, ctxFor(prisma));
    expect(result).toEqual({
      ok: true,
      data: {
        dryRun: true,
        channels: { candidates: 2, purged: 0, incomplete: 0, skipped: 0, failed: 0, videosDeleted: 0, videosRetained: 0, ids: ["c1", "c2"] },
        accounts: { candidates: 1, deleted: 0, waiting: 0, skipped: 0, failed: 0 },
      },
    });
    const where = prisma.creator.count.mock.calls[0][0].where;
    expect(where).toMatchObject({ status: "DELETED", deleteAfter: { lte: NOW }, purgedAt: null, id: { not: "main" } });
    expect(prisma.user.count.mock.calls[0][0].where).toEqual({ isDeleted: false, deletionScheduledAt: { lte: NOW } });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.creator.update).not.toHaveBeenCalled();
    expect(prisma.video.findMany).not.toHaveBeenCalled();
  });
});
