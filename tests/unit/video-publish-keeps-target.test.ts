import { describe, expect, it, vi } from "vitest";
import { requestPublishAfterAssetReady } from "@/lib/modules/video/application/publish-after-asset-ready.use-case";

// Audit 2026-12-28: finishing an upload asked for auto-publication without a target and turned "Niepubliczny" public.
async function stored(current: Record<string, unknown>, visibility?: "PUBLISHED" | "UNLISTED") {
  const update = vi.fn();
  const tx = { video: { findUnique: vi.fn().mockResolvedValue({ status: "DRAFT", ...current }), update }, auditLog: { create: vi.fn() } };
  Object.assign(tx, { auditEvent: { create: vi.fn() } });
  const ctx = { prisma: { ...tx, $transaction: (fn: (t: unknown) => unknown) => fn(tx) }, requestId: "r", actor: { type: "guest" } } as never;
  await requestPublishAfterAssetReady("v1", ctx, visibility);
  return update.mock.calls[0][0].data.publishAfterAssetReadyVisibility;
}

describe("requestPublishAfterAssetReady without a target", () => {
  it("keeps the target chosen earlier", async () => {
    expect(await stored({ publishAfterAssetReady: true, publishAfterAssetReadyVisibility: "UNLISTED" })).toBe("UNLISTED");
  });
  it("keeps an unknown target unknown", async () => {
    expect(await stored({ publishAfterAssetReady: true, publishAfterAssetReadyVisibility: null })).toBeNull();
  });
  it("publishes when nothing was chosen before (the panel's checkbox)", async () => {
    expect(await stored({ publishAfterAssetReady: false, publishAfterAssetReadyVisibility: null })).toBe("PUBLISHED");
  });
  it("an explicit target wins", async () => {
    expect(await stored({ publishAfterAssetReady: true, publishAfterAssetReadyVisibility: "PUBLISHED" }, "UNLISTED")).toBe("UNLISTED");
  });
});
