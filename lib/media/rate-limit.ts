import { NextRequest } from 'next/server';
import { getClientIp } from '@/lib/api/client-ip';

export function getMediaClientIp(req: NextRequest) {
  return getClientIp(req.headers);
}

export function buildMediaRateLimitKey({ userId, ip, mediaId }: { userId: string | null; ip: string; mediaId: string }) {
  const actor = userId ? `user:${userId}` : `ip:${ip || 'unknown'}`;
  return `media:${actor}:${mediaId}`;
}

export const MEDIA_RATE_WINDOW_MS = 60 * 1000;

/** Playback plans per minute and video. A guest is counted by IP, and one mobile network puts many people behind one IP. */
export function mediaRateLimit(userId: string | null): number {
  return userId ? 60 : 600;
}
