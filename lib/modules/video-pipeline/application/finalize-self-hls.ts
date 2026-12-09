import { readFile } from "node:fs/promises";
import { PrismaClient, VideoEncodeJob } from "@prisma/client";
import { createAppContext } from "@/lib/modules/shared/app-context";
import { R2ThumbnailStorageClient } from "@/lib/modules/media";
import { VideoPlaybackRouteService, attemptPublishAfterAssetReady, syncPublicThumbnailById } from "@/lib/modules/video";
import { createScopedLogger } from "@/lib/logger";
import type { ExistingEncodeOutput, FinalizeInput, ProcessorPorts } from "./process-encode-job";
import { hlsAssetKey, isSafeFirstFrameFile } from "../domain/keys";
import { RouteActivationOutcomeUnknownError } from "../domain/route-activation-outcome-unknown";

const logger = createScopedLogger("FinalizeSelfHls");

const DEFAULT_THUMBNAIL = "/logo.png";

function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

/**
 * The only place an encode job becomes visible to viewers. It runs after every HLS object is
 * verified in R2: it creates the SELF_HLS asset (READY), moves the active playback route to it
 * (the publication blockers read that route), fills in a poster thumbnail only when the video
 * has none, and finally asks for the pending auto-publish. Idempotent on the asset key.
 */
export function createSelfHlsFinalizer(prisma: PrismaClient): ProcessorPorts["finalizer"] {
  const ctx = createAppContext({ prisma, actor: { type: "system", reason: "video_encode_worker" } });

  return {
    async findExisting(job: VideoEncodeJob, _assetKey: string) {
      const legacyKey = hlsAssetKey(job.videoId, job.versionNumber);
      const asset = await prisma.videoAsset.findFirst({
        where: {
          videoId: job.videoId,
          provider: "SELF_HLS",
          processingState: "READY",
          OR: [{ objectKey: legacyKey }, { objectKey: { startsWith: `${legacyKey}/attempts/` } }],
        },
        select: { id: true, objectKey: true, playbackRoutes: { where: { status: "ACTIVE" }, select: { id: true }, take: 1 } },
      });
      return asset && asset.playbackRoutes.length > 0 ? { assetId: asset.id, assetKey: asset.objectKey } satisfies ExistingEncodeOutput : null;
    },

    async finalize(input: FinalizeInput) {
      const { job, assetKey } = input;
      const created = await prisma.videoAsset.findFirst({
        where: { videoId: job.videoId, provider: "SELF_HLS", objectKey: assetKey },
        select: { id: true },
      });
      const assetId =
        created?.id ??
        (
          await prisma.videoAsset.create({
            data: {
              videoId: job.videoId,
              provider: "SELF_HLS",
              objectKey: assetKey,
              bucket: input.hlsBucket,
              mimeType: "application/x-mpegURL",
              processingState: "READY",
              processingEndedAt: new Date(),
              isPrimary: false,
              sizeBytes: Number.isFinite(input.totalBytes) && input.totalBytes >= 0 ? BigInt(Math.trunc(input.totalBytes)) : null,
              firstFrameFile: isSafeFirstFrameFile(input.firstFrameFile) ? input.firstFrameFile : null,
            },
            select: { id: true },
          })
        ).id;

      try {
        await new VideoPlaybackRouteService().activateRoute(
          {
            videoId: job.videoId,
            assetId,
            activatedBy: "POLICY",
            reason: `own HLS encode job ${job.id} attempt ${job.attemptId ?? "legacy"}`,
            encodeClaim: { jobId: job.id, workerId: job.workerId ?? "", attemptId: job.attemptId },
          },
          ctx,
        );
      } catch (error) {
        // The transaction can commit while its acknowledgement is lost. Reconcile the exact asset before cleanup;
        // deleting a committed route's files would turn a transient DB error into a broken active video.
        let activeRoute;
        try {
          activeRoute = await prisma.videoPlaybackRoute.findFirst({
            where: { videoId: job.videoId, assetId, status: "ACTIVE" },
            select: { id: true },
          });
        } catch (reconcileError) {
          logger.error("route activation outcome is unknown; preserving HLS output", {
            jobId: job.id,
            attemptId: job.attemptId,
            assetId,
            error: String(reconcileError),
          });
          throw new RouteActivationOutcomeUnknownError(reconcileError);
        }
        if (activeRoute) return { assetId };
        // An unactivated row is safe to remove whether it was created now or left by an earlier failed attempt.
        await prisma.videoAsset.delete({ where: { id: assetId } }).catch(() => undefined);
        throw error;
      }

      await applyVideoDetails(prisma, input).catch((error: unknown) => logger.warn("poster/duration step failed (non-fatal)", { jobId: job.id, error: String(error) }));

      const ownerAndChannel = await prisma.videoEncodeJob.findFirst({
        where: { id: job.id, status: "RUNNING", workerId: job.workerId, attemptId: job.attemptId },
        select: { id: true, channelId: true, video: { select: { creatorId: true } } },
      }).catch((error: unknown) => {
        logger.warn("encode owner check after route commit failed", { jobId: job.id, attemptId: job.attemptId, error: String(error) });
        return null;
      });
      if (!ownerAndChannel) return { assetId };
      const channelId = ownerAndChannel.video.creatorId;
      if (!channelId || ownerAndChannel.channelId !== channelId) {
        logger.error("auto-publish refused: encode job channel does not match its video", {
          jobId: job.id,
          videoId: job.videoId,
          jobChannelId: ownerAndChannel.channelId,
          videoChannelId: channelId,
        });
        return { assetId };
      }

      try {
        const outcome = await attemptPublishAfterAssetReady(job.videoId, createAppContext({
          prisma,
          actor: { type: "system", reason: "video_encode_worker" },
          channelId,
        }), "SELF_HLS");
        logger.info("auto-publish outcome", { jobId: job.id, videoId: job.videoId, channelId, outcome });
        if (outcome === "refused" || outcome === "failed") {
          logger.warn("auto-publish did not complete", { jobId: job.id, videoId: job.videoId, channelId, outcome });
        }
      } catch (error) {
        logger.warn("auto-publish after encode failed (non-fatal)", { jobId: job.id, error: String(error) });
      }
      return { assetId };
    },
  };

  async function applyVideoDetails(db: PrismaClient, input: FinalizeInput) {
    const video = await db.video.findUnique({ where: { id: input.job.videoId }, select: { id: true, status: true, thumbnailUrl: true, duration: true } });
    if (!video) return;
    const data: { duration?: string; thumbnailUrl?: string } = {};
    const durationSeconds = Number((input.meta.source as { durationSeconds?: number } | undefined)?.durationSeconds);
    if (!video.duration && Number.isFinite(durationSeconds) && durationSeconds > 0) data.duration = formatDuration(durationSeconds);

    const hasThumbnail = Boolean(video.thumbnailUrl) && video.thumbnailUrl !== DEFAULT_THUMBNAIL;
    if (!hasThumbnail && R2ThumbnailStorageClient.isConfigured()) {
      const bytes = new Uint8Array(await readFile(input.posterPath));
      const { storageUrl } = await new R2ThumbnailStorageClient().putPrivate({
        scope: `videos/${video.id}/covers`,
        bytes,
        contentType: "image/jpeg",
        extension: "jpg",
      });
      data.thumbnailUrl = storageUrl;
    }
    if (Object.keys(data).length === 0) return;
    const updated = await db.video.updateMany({
      where: {
        id: video.id,
        encodeJobs: { some: { id: input.job.id, status: "RUNNING", workerId: input.job.workerId, attemptId: input.job.attemptId } },
      },
      data,
    });
    if (updated.count === 0) return;
    if (data.thumbnailUrl && video.status === "PUBLISHED") await syncPublicThumbnailById(video.id, ctx);
  }
}
