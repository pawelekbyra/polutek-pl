/**
 * The first-frame cover of a playable own-HLS plan (docs/operations/VIDEO-PIPELINE.md §11): the image the player shows
 * until the first real frame plays. It lives inside the HLS output in the private bucket and is served by the
 * delivery Worker under the SAME token as the stream, so only a plan that may play (after checkVideoAccess() and the
 * premiere gate, CLAUDE.md §4.3) ever carries its URL; a denied plan, a lock or a guest wall never does.
 * The file name check mirrors isSafeFirstFrameFile() in lib/modules/video-pipeline/domain/keys.ts.
 */
const FIRST_FRAME_FILE_RE = /^[a-z0-9][a-z0-9-]{0,62}\.(?:jpg|webp)$/;

export function firstFrameCoverUrl(deliveryPrefix: string, firstFrameFile: string | null | undefined): string | null {
  if (!deliveryPrefix || typeof firstFrameFile !== 'string' || !FIRST_FRAME_FILE_RE.test(firstFrameFile)) return null;
  return `${deliveryPrefix}/${firstFrameFile}`;
}
