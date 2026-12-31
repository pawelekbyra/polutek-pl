import { AppContext } from "@/lib/modules/shared/app-context";
import { UseCaseResult } from "@/lib/modules/shared/result";
import { checkVideoAccess } from "@/lib/modules/access";
import { setNxEx } from "@/lib/rate-limit";
import { RecordPlaybackEventInput, PLAYBACK_EVENT_TYPES, PLAYBACK_MAX_WATCH_INCREMENT_MS, PLAYBACK_SESSION_MAX_AGE_MS } from "../domain/video.dto";
import {
    InvalidPlaybackSessionError,
    PlaybackSessionOwnershipMismatchError,
    PlaybackSessionAnonymousForbiddenError,
    PlaybackSessionRequiresAuthError,
    PlaybackSessionFingerprintMismatchError,
    PlaybackSessionExpiredError,
    PlaybackSessionRequiredError,
    InvalidPlaybackEventTypeError,
    PlaybackAccessDeniedError
} from "../domain/video.errors";
import { VideoPlaybackRepository } from "../infrastructure/video-playback.repository";

export interface RecordPlaybackEventResult {
    success: true;
    throttled?: boolean;
    viewCounted?: boolean;
}

type SanitizedPlaybackMetadataValue =
  | string
  | number
  | boolean
  | null
  | SanitizedPlaybackMetadataValue[]
  | { [key: string]: SanitizedPlaybackMetadataValue };

const forbiddenMetadataFragments = ['url', 'playbackurl', 'signedurl', 'token', 'secret', 'authorization', 'cookie', 'signature'];

function isForbiddenMetadataKey(key: string): boolean {
  const lowerKey = key.toLowerCase();
  return forbiddenMetadataFragments.some(fragment => lowerKey.includes(fragment));
}

function isMetadataRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}


/** Events after which the video is playing again: they only move the session's "playing since" mark. */
const WATCH_START_EVENTS = new Set(['PLAY_STARTED', 'PLAY_RESUMED']);
/** Events sent while (or right when stopping) playing: they add the time since the mark to totalWatchMs. */
const WATCH_ACCRUAL_EVENTS = new Set(['HEARTBEAT', 'PROGRESS', 'WATCHED_10_SECONDS', 'PLAY_PAUSED', 'ENDED']);

function getWatchedViewThresholdMs(durationMs: number | null | undefined): number {
  if (Number.isFinite(durationMs) && durationMs && durationMs > 0) {
    return Math.min(10000, Math.floor(durationMs * 0.9));
  }

  return 10000;
}

function hasCredibleWatchedViewEvidence(params: {
  positionMs?: number | null;
  durationMs?: number | null;
  firstPlayAt?: Date | null;
  maxProgressMs?: number | null;
}): boolean {
  const thresholdMs = getWatchedViewThresholdMs(params.durationMs);
  const positionMs = Number.isFinite(params.positionMs) && params.positionMs ? Math.max(0, params.positionMs) : 0;
  const maxProgressMs = Number.isFinite(params.maxProgressMs) && params.maxProgressMs ? Math.max(0, params.maxProgressMs) : 0;

  if (maxProgressMs >= thresholdMs) return true;

  return Boolean(params.firstPlayAt && positionMs >= thresholdMs);
}

function sanitizePlaybackMetadataValue(value: unknown, depth = 0): SanitizedPlaybackMetadataValue | undefined {
  if (value === null || value === undefined) return value;

  if (typeof value === 'string') {
    return value.length > 500 ? value.substring(0, 500) : value;
  }

  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value !== 'object') return undefined;

  if (depth >= 3) return undefined;

  if (Array.isArray(value)) {
    return value
      .slice(0, 20)
      .map(item => sanitizePlaybackMetadataValue(item, depth + 1))
      .filter((item): item is SanitizedPlaybackMetadataValue => item !== undefined);
  }

  return sanitizePlaybackMetadata(value, depth + 1);
}

function sanitizePlaybackMetadata(metadata: unknown, depth = 0): Record<string, SanitizedPlaybackMetadataValue> | undefined {
  if (!isMetadataRecord(metadata)) return undefined;

  const result: Record<string, SanitizedPlaybackMetadataValue> = {};
  const allowedKeys = Object.keys(metadata)
    .filter(key => !isForbiddenMetadataKey(key))
    .slice(0, 20);

  for (const key of allowedKeys) {
    const value = sanitizePlaybackMetadataValue(metadata[key], depth);
    if (value !== undefined) {
      result[key] = value;
    }
  }

  return Object.keys(result).length > 0 ? result : undefined;
}

/** Anybody may send events without an account: free text is cut short, so the table cannot be filled with it. */
const cut = (value: unknown, max: number): string | undefined => (typeof value === 'string' ? value.slice(0, max) : undefined);
const PLAYBACK_METADATA_MAX_CHARS = 4000;

function boundedMetadata(metadata: unknown) {
    const clean = sanitizePlaybackMetadata(metadata);
    return clean && JSON.stringify(clean).length <= PLAYBACK_METADATA_MAX_CHARS ? clean : undefined;
}

export async function recordPlaybackEventUseCase(
    input: RecordPlaybackEventInput,
    ctx: AppContext
): Promise<UseCaseResult<RecordPlaybackEventResult>> {
    const { videoId, sessionId, type, positionMs, durationMs, metadata, ipHash, uaHash, fingerprint } = input;
    const { actor, db, prisma: rawPrisma } = ctx;
    const userId = actor.type === 'user' ? actor.userId : (actor.type === 'admin' ? actor.userId : null);

    if (!PLAYBACK_EVENT_TYPES.includes(type)) {
        return { ok: false, error: new InvalidPlaybackEventTypeError() };
    }

    const accessResult = await checkVideoAccess({ videoIdOrSlug: videoId }, ctx);
    if (!accessResult.ok) {
        return { ok: false, error: accessResult.error };
    }

    const access = accessResult.data;
    if (!access.hasAccess && type !== 'ACCESS_ERROR') {
        return { ok: false, error: new PlaybackAccessDeniedError(access.reason) };
    }

    const repo = new VideoPlaybackRepository(rawPrisma);
    let session = null;

    if (sessionId) {
        session = await repo.findSessionById(sessionId);
        if (!session || session.videoId !== videoId) {
            return { ok: false, error: new InvalidPlaybackSessionError() };
        }

        if (userId) {
            if (session.userId && session.userId !== userId) {
                return { ok: false, error: new PlaybackSessionOwnershipMismatchError() };
            }
            if (!session.userId) {
                return { ok: false, error: new PlaybackSessionAnonymousForbiddenError() };
            }
        } else {
            if (session.userId) {
                 return { ok: false, error: new PlaybackSessionRequiresAuthError() };
            }
            if (session.ipHash !== ipHash || session.userAgentHash !== uaHash) {
                return { ok: false, error: new PlaybackSessionFingerprintMismatchError() };
            }
        }

        const currentTime = ctx.now ? ctx.now() : new Date();
        const sessionAgeMs = currentTime.getTime() - session.createdAt.getTime();
        if (sessionAgeMs > PLAYBACK_SESSION_MAX_AGE_MS) {
            return { ok: false, error: new PlaybackSessionExpiredError() };
        }
    } else if (['WATCHED_10_SECONDS', 'PROGRESS', 'HEARTBEAT'].includes(type)) {
        return { ok: false, error: new PlaybackSessionRequiredError() };
    }

    const isProgressOrHeartbeat = ['PROGRESS', 'HEARTBEAT'].includes(type);
    const marksPlaybackStart = WATCH_START_EVENTS.has(type);
    const accruesWatchTime = WATCH_ACCRUAL_EVENTS.has(type);
    let shouldSaveEvent = true;

    if (sessionId && (marksPlaybackStart || accruesWatchTime)) {
        const now = ctx.now ? ctx.now() : new Date();
        const lastMark = session?.lastHeartbeatAt || session?.createdAt || now;
        const sinceLastMarkMs = Math.max(0, now.getTime() - lastMark.getTime());

        // Heartbeats closer than 10 s to the previous mark are dropped (duplicates, chatty clients).
        const shouldUpdateStats = !isProgressOrHeartbeat || sinceLastMarkMs >= 10000;
        if (!shouldUpdateStats) shouldSaveEvent = false;

        if (shouldUpdateStats) {
            // `lastHeartbeatAt` is the "playing since" mark: a (re)start only moves it; every other
            // event adds the time since the mark, capped so a pause or a sleeping tab never counts.
            const incrementMs = accruesWatchTime ? Math.min(sinceLastMarkMs, PLAYBACK_MAX_WATCH_INCREMENT_MS) : 0;

            await repo.updateSession(sessionId, {
                lastHeartbeatAt: now,
                firstPlayAt: type === 'PLAY_STARTED' && !session?.firstPlayAt ? now : undefined,
                totalWatchMs: { increment: Math.floor(incrementMs) },
                maxProgressMs: positionMs ? Math.max(session?.maxProgressMs || 0, positionMs) : undefined,
                durationMs: durationMs || undefined,
            }).catch(err => console.warn("[SESSION_UPDATE_ERROR]", err));
        }
    }

    if (shouldSaveEvent) {
        await repo.createEvent({
            session: sessionId ? { connect: { id: sessionId } } : undefined,
            video: { connect: { id: videoId } },
            userId,
            type,
            positionMs,
            durationMs,
            bufferedMs: input.bufferedMs,
            volume: input.volume,
            muted: input.muted,
            fullscreen: input.fullscreen,
            errorCode: cut(input.errorCode, 100),
            errorMessage: cut(input.errorMessage, 500),
            provider: cut(input.provider, 50),
            sourceKind: cut(input.sourceKind, 50),
            metadata: boundedMetadata(metadata)
        });
    }

    let viewCounted = false;

    const hasCredibleWatchedEvidence = type === 'WATCHED_10_SECONDS' && session
        ? hasCredibleWatchedViewEvidence({
            positionMs,
            durationMs: durationMs || session.durationMs,
            firstPlayAt: session.firstPlayAt,
            maxProgressMs: session.maxProgressMs,
        })
        : false;

    if (type === 'WATCHED_10_SECONDS' && session && hasCredibleWatchedEvidence && !session.isAdminPreview && !session.countedAsView) {
        const identifier = userId ? `u:${userId}` : `f:${fingerprint}`;
        const lockKey = `video:view:${videoId}:${identifier}`;
        let isNewView = true;
        try {
          isNewView = await setNxEx(lockKey, '1', 86400);
        } catch {
          // Redis unavailable — proceed without deduplication guarantee
        }

        if (isNewView) {
            const recordViewResult = await db.writeTransaction(async (tx) => {
                const txRepo = new VideoPlaybackRepository(tx);
                return txRepo.recordView(videoId, sessionId!, userId, ipHash);
            });
            viewCounted = recordViewResult.counted;
        } else {
            await repo.markSessionAsViewed(sessionId!);
        }
    }

    return {
        ok: true,
        data: {
            success: true,
            throttled: isProgressOrHeartbeat && !shouldSaveEvent ? true : undefined,
            viewCounted: type === 'WATCHED_10_SECONDS' ? viewCounted : undefined
        }
    };
}
