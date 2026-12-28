import { AppError } from "@/lib/modules/shared/app-error";

export class AutoPublishCancelledError extends AppError {
  constructor() {
    super("Automatyczna publikacja została anulowana.", 409, "AUTO_PUBLISH_CANCELLED");
  }
}

/**
 * Inside the publication transaction of an automatic publication: locks the film and stops when the creator
 * cancelled it in the meantime ("Anuluj automatyczną publikację" updates the same row).
 */
export async function assertAutoPublishStillPending(tx: any, videoId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "Video" WHERE "id" = ${videoId} FOR UPDATE`;
  const row = await tx.video.findUnique({ where: { id: videoId }, select: { publishAfterAssetReady: true } });
  if (!row?.publishAfterAssetReady) throw new AutoPublishCancelledError();
}
