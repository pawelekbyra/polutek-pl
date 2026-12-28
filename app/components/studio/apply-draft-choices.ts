import { forgetStudioDraft, rememberedStudioDraft } from "@/lib/video-upload/studio-resume";
import { jsonBody, StudioApiError, studioApi } from "./studio-client";
import type { VisibilityFields } from "./video-form";

/**
 * The wizard found the draft of an earlier, interrupted attempt: what was chosen now wins over what that draft was
 * created with (details, premiere date and what the video becomes after processing).
 */
export async function applyChoicesToDraft(videoId: string, details: Record<string, unknown>, fields: VisibilityFields): Promise<void> {
  const videoPath = `/api/studio/videos/${encodeURIComponent(videoId)}`;
  await studioApi(videoPath, { method: "PATCH", ...jsonBody({ ...details, premiereAt: fields.premiereAt }) });
  const action = !fields.publishAfterAssetReady
    ? "cancel_auto_publish"
    : fields.publishAs === "UNLISTED" ? "auto_unlist" : "auto_publish";
  await studioApi(`${videoPath}/publish`, { method: "POST", ...jsonBody({ action }) });
}

/** The draft an earlier attempt with this file left behind, if it still exists; forgets one that does not. */
export async function findDraftToReuse(file: File): Promise<string | null> {
  const id = await rememberedStudioDraft(file);
  if (!id) return null;
  try {
    const existing = await studioApi<{ id: string }>(`/api/studio/videos/${encodeURIComponent(id)}`);
    if (existing.id === id) return id;
  } catch (error) {
    if (!(error instanceof StudioApiError && error.status === 404)) throw error;
  }
  await forgetStudioDraft(file);
  return null;
}
