import { describe, expect, it, vi } from "vitest";
import { CommentStatus } from "@prisma/client";

vi.mock("@/lib/modules/access", () => ({ checkVideoAccess: vi.fn(async () => ({ ok: true, data: { hasAccess: false, reason: "PASS_REQUIRED" } })) }));
vi.mock("@/lib/modules/audit", () => ({ recordAuditEventSafe: vi.fn(), recordAuditEvent: vi.fn() }));

import { createAppContext } from "@/lib/modules/shared/app-context";
import { deleteComment } from "@/lib/modules/comments/application/delete-comment.use-case";
import { canModerateVideoComments } from "@/lib/modules/comments/application/authorize-comments";
import { toPanelComment } from "@/lib/modules/comments/application/list-panel-comments.use-case";

function ctxFor(actor: unknown, prisma: unknown) {
  return createAppContext({ actor: actor as never, prisma: prisma as never });
}

describe("comments: audit 2026-12-28", () => {
  it("the author removes their own comment after losing access to the video", async () => {
    const updateMany = vi.fn(async () => ({ count: 1 }));
    const prisma = {
      comment: { findUnique: vi.fn(async () => ({ id: "c1", authorId: "me", videoId: "v1" })), updateMany },
      video: { findUnique: vi.fn(async () => ({ creator: { id: "ch1", userId: "owner", status: "ACTIVE", members: [] } })) },
    };
    const result = await deleteComment({ commentId: "c1" }, ctxFor({ type: "user", userId: "me" }, prisma));
    expect(result.ok).toBe(true);
    expect(updateMany).toHaveBeenCalled();
  });

  it("a channel owner whose account also has the ADMIN role moderates their own videos", async () => {
    const prisma = { video: { findUnique: vi.fn(async () => ({ creator: { id: "ch1", userId: "owner", status: "ACTIVE", members: [] } })) } };
    expect(await canModerateVideoComments(ctxFor({ type: "admin", userId: "owner" }, prisma), "v1")).toBe(true);
  });

  it("the Studio list does not say who reported a comment", () => {
    const record = {
      id: "c1", text: "x", status: CommentStatus.VISIBLE, deletedReason: null, createdAt: new Date(), parentId: null, video: null, author: null,
      likesCount: 0, reportsCount: 1, isHearted: false, pinnedAt: null, replies: [], _count: { replies: 0 },
      reports: [{ id: "r1", reason: "SPAM", note: "secret", createdAt: new Date(), reporter: { name: "Ala", isDeleted: false } }],
    } as never;
    expect(toPanelComment(record, new Date(), { showReporters: false }).pendingReports[0]).toMatchObject({ reporter: "", note: null });
  });
});
