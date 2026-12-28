import type { AppContext } from "@/lib/modules/shared/app-context";

/**
 * A moderation decision changes whether a film's cover may sit in the public bucket (removed = no, restored = yes).
 * Called after the commit; the sync itself never throws. Imported late: the video module imports this one.
 */
export async function syncCoverAfterModeration(ctx: AppContext, videoId: string): Promise<void> {
  const { syncPublicThumbnailById } = await import("@/lib/modules/video/application/sync-public-thumbnail.service");
  await syncPublicThumbnailById(videoId, ctx);
}
