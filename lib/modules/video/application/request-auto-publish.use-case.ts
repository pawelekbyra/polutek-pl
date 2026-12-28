import { AppContext } from "@/lib/modules/shared/app-context";
import { UseCaseResult, ok, fail } from "@/lib/modules/shared/result";
import { AppError } from "@/lib/modules/shared/app-error";
import { MainChannelService } from "@/lib/modules/channel";
import { authorize } from "@/lib/modules/authz";
import { AdminVideoDto, toAdminVideoDto } from "../domain/video.dto";
import { VideoRepository } from "../infrastructure/video.repository";
import { VideoNotFoundError } from "../domain/video.errors";
import { VideoPolicy } from "../domain/video.policy";
import { requestPublishAfterAssetReady } from "./publish-after-asset-ready.use-case";
import type { ReadyVisibility } from "./ready-visibility";

/**
 * Sets (or changes) what a not-yet-published video becomes when processing finishes. The Studio wizard uses it when
 * an interrupted upload is resumed with another visibility than the draft was created with. Same permission as publishing.
 */
export async function requestAutoPublish(
  videoId: string,
  visibility: ReadyVisibility,
  ctx: AppContext,
): Promise<UseCaseResult<AdminVideoDto, VideoNotFoundError | AppError>> {
  const channel = await MainChannelService.getRequired(ctx);
  const denied = await authorize(ctx, "video.publish", { channel: { id: channel.id, ownerUserId: channel.userId, status: channel.status } });
  if (denied) return fail(denied);

  const repository = new VideoRepository(ctx.prisma);
  const video = await repository.findByIdForMainChannel(videoId, channel.id);
  if (!video || !VideoPolicy.isOnMainChannel(video, channel.id)) return fail(new VideoNotFoundError(videoId));

  await requestPublishAfterAssetReady(videoId, ctx, visibility);

  const fresh = await repository.findByIdForMainChannel(videoId, channel.id);
  if (!fresh) return fail(new VideoNotFoundError(videoId));
  return ok(toAdminVideoDto(fresh));
}
