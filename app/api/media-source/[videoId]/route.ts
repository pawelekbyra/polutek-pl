import { auth } from "@/lib/auth/server";
import { NextRequest, NextResponse } from "next/server";
import { createScopedLogger } from "@/lib/logger";
import { getCorrelationId } from "@/lib/utils/correlation";
import { PlaybackService, toPublicPlaybackPlan } from "@/lib/modules/playback";
import { rateLimit } from "@/lib/rate-limit";
import {
  buildMediaRateLimitKey,
  getMediaClientIp,
  mediaRateLimit,
  MEDIA_RATE_WINDOW_MS,
} from "@/lib/media/rate-limit";
import { recordAlert } from "@/lib/observability";
import { handleApiError } from "@/lib/errors";
import { clientFingerprint } from "@/lib/modules/privacy";
import { getActorFromAuth } from "@/lib/api/auth";
import { createAppContext } from "@/lib/modules/shared/app-context";

export const dynamic = "force-dynamic";

const SESSION_ID_RE = /^[A-Za-z0-9_-]{8,64}$/;

export async function GET(req: NextRequest, props: { params: Promise<{ videoId: string }> }) {
  const params = await props.params;
  const requestId = getCorrelationId();
  const scopedLogger = createScopedLogger(requestId);
  const videoId = params.videoId;

  if (!videoId) {
    return NextResponse.json(
      { error: "Video ID is required" },
      { status: 400 },
    );
  }

  try {
    const actor = await getActorFromAuth({ allowDegraded: true });
    const rateLimitResult = await rateLimit({
      key: `media-source:${buildMediaRateLimitKey({ userId: actor.type === "user" ? actor.userId : null, ip: getMediaClientIp(req), mediaId: videoId })}`,
      limit: mediaRateLimit(actor.type === "user" ? actor.userId : null),
      windowMs: MEDIA_RATE_WINDOW_MS,
    });

    if (!rateLimitResult.success) {
      recordAlert("media_source.rate_limited", { videoId });
      return NextResponse.json(
        {
          error: "RATE_LIMITED",
          message: "Zbyt wiele zapytań o źródło wideo. Spróbuj za chwilę.",
        },
        { status: 429 },
      );
    }

    const ip = getMediaClientIp(req) || "unknown";
    const ua = req.headers.get("user-agent") || "unknown";
    // Keyed hashes (HMAC): /api/videos/[id]/playback-event checks events against these.
    const { ipHash, uaHash } = clientFingerprint(ip, ua);

    // `?session=<id>`: an open player renewing its delivery token keeps its playback session
    // (PlaybackService still runs the full access check and decides whether the id may be kept).
    const sessionParam = req.nextUrl.searchParams.get("session");
    const reuseSessionId = sessionParam && SESSION_ID_RE.test(sessionParam) ? sessionParam : undefined;

    const ctx = createAppContext({ actor, requestId: requestId || undefined });
    const playbackPlan = await PlaybackService.createPlaybackPlanWithContext(
      videoId,
      ctx,
      ipHash,
      uaHash,
      { reuseSessionId },
    );

    // One sanitizer for every plan that reaches a browser (also used by the server-rendered home
    // page): no raw storage URL, redacted warnings, and a plan that cannot play carries no source
    // or playback session. Legacy compatibility fields are set only for a playable plan.
    const response = toPublicPlaybackPlan(playbackPlan, {
      onRawUrlBlocked: () => scopedLogger.error("[MEDIA_SOURCE_RAW_URL_BLOCKED]", { videoId }),
    });

    if (!response.access.allowed) {
      return NextResponse.json(response, { status: 403 });
    }

    // Never CDN-cache this response: it carries a per-viewer playbackSessionId
    // bound to the requester's IP/UA fingerprint. A shared cached copy hands
    // one viewer's session to everyone else, whose playback events then fail
    // fingerprint validation with 403 for the whole watch session.
    return NextResponse.json(response, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch (error) {
    scopedLogger.error("[MEDIA_SOURCE_GET_ERROR]", error);
    return handleApiError(error);
  }
}
