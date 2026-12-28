/** DP02: signing in during the grace period cancels a channel owner's scheduled deletion; after it, sign-in is refused. */
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  findUnique: vi.fn(),
  cancel: vi.fn(),
}));

vi.mock("@/lib/prisma", () => ({ prisma: { user: { findUnique: h.findUnique } } }));
vi.mock("@/lib/modules/account-lifecycle/application/owner-account-deletion", () => ({ cancelScheduledAccountDeletion: h.cancel }));

import { beforeSessionCreate } from "@/lib/auth/hooks";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("beforeSessionCreate and a scheduled owner deletion", () => {
  it("an ordinary account signs in without touching the deletion module", async () => {
    h.findUnique.mockResolvedValue({ isDeleted: false, deletionScheduledAt: null });
    await expect(beforeSessionCreate({ userId: "u1" })).resolves.toBeUndefined();
    expect(h.cancel).not.toHaveBeenCalled();
  });

  it("a deleted account never gets a session", async () => {
    h.findUnique.mockResolvedValue({ isDeleted: true, deletionScheduledAt: null });
    await expect(beforeSessionCreate({ userId: "u1" })).rejects.toMatchObject({ body: expect.objectContaining({ code: "ACCOUNT_DELETED" }) });
  });

  it("during the grace period the sign-in restores the account and goes on", async () => {
    h.findUnique.mockResolvedValue({ isDeleted: false, deletionScheduledAt: new Date(Date.now() + 86_400_000) });
    h.cancel.mockResolvedValue({ kind: "RESTORED", channelsRestored: 1 });
    await expect(beforeSessionCreate({ userId: "u1" })).resolves.toBeUndefined();
    expect(h.cancel).toHaveBeenCalledWith(expect.objectContaining({ actor: { type: "system", reason: "account-restore-on-sign-in" } }), { userId: "u1" });
  });

  it("after the grace period the sign-in is refused", async () => {
    h.findUnique.mockResolvedValue({ isDeleted: false, deletionScheduledAt: new Date(Date.now() - 1000) });
    h.cancel.mockResolvedValue({ kind: "EXPIRED" });
    await expect(beforeSessionCreate({ userId: "u1" })).rejects.toMatchObject({ body: expect.objectContaining({ code: "ACCOUNT_DELETED" }) });
  });

  it("a failing restore fails the sign-in (never a session on an account still scheduled for deletion)", async () => {
    h.findUnique.mockResolvedValue({ isDeleted: false, deletionScheduledAt: new Date(Date.now() + 86_400_000) });
    h.cancel.mockRejectedValue(new Error("db down"));
    await expect(beforeSessionCreate({ userId: "u1" })).rejects.toThrow("db down");
  });
});

describe("scheduled deletion with two-step verification", () => {
  const scheduled = { isDeleted: false, deletionScheduledAt: new Date(Date.now() + 86_400_000), twoFactorEnabled: true };

  it("the password alone does not cancel it", async () => {
    h.findUnique.mockResolvedValue(scheduled);
    await expect(beforeSessionCreate({ userId: "u1" }, { path: "/sign-in/email" })).resolves.toBeUndefined();
    expect(h.cancel).not.toHaveBeenCalled();
  });

  it("the session made after the code cancels it", async () => {
    h.findUnique.mockResolvedValue(scheduled);
    h.cancel.mockResolvedValue({ kind: "RESTORED", channelsRestored: 1 });
    await beforeSessionCreate({ userId: "u1" }, { path: "/two-factor/verify-totp" });
    expect(h.cancel).toHaveBeenCalled();
  });
});
