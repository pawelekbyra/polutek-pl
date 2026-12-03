import { createHmac, timingSafeEqual } from "node:crypto";
import { SelfHlsTokenService } from "../infrastructure/self-hls-token.service";

/**
 * Temporary owner preview of the burned-in watermark on EXISTING videos (docs/operations/WATERMARK-BACKFILL.md,
 * "Podgląd na żywo"). The watermarked copies were encoded outside the queue into the extra R2 prefix
 * videos/<id>/v/wmprev/ (no VideoAsset, no route, nothing in the database): the live film is untouched.
 * The page /podglad-znaku plays both through the normal Worker with ordinary HLS tokens.
 * Access: a signed-in session (middleware) plus the preview key derived from HLS_TOKEN_SECRET, so no new secret
 * and no admin route on www (CLAUDE.md 4.14). Remove this file and the page together with the R2 prefix.
 */
export const WATERMARK_PREVIEW_VERSION = "wmprev";

export type WatermarkPreviewVideo = {
  videoId: string;
  title: string;
  note: string;
  /** Version that plays today (no watermark), for the side-by-side comparison. */
  cleanVersion: string;
};

export const WATERMARK_PREVIEW_VIDEOS: readonly WatermarkPreviewVideo[] = [
  { videoId: "aa229b35-e37d-46a2-959b-d016ad7b6a68", title: "dla-patronow", note: "1080p, 23 s, 25 kl./s", cleanVersion: "v2" },
  { videoId: "6f12ebad-5a0e-4eb4-99a1-b62b0a249bdd", title: "test-transkodowania", note: "720p, 60 s, 30 kl./s", cleanVersion: "v2" },
  { videoId: "c52f0407-b0e8-4b5c-b6d3-a9f152653002", title: "czesc (szkic)", note: "720p, 36 s, 60 kl./s", cleanVersion: "v2" },
];

/** Preview tokens live 6 h; reloading the page signs new ones. */
export const WATERMARK_PREVIEW_TTL_SECONDS = 6 * 60 * 60;

export function watermarkPreviewKey(secret: string): string {
  return createHmac("sha256", secret).update("watermark-preview:v1").digest("base64url").slice(0, 32);
}

export function isWatermarkPreviewKey(candidate: string | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  const secret = SelfHlsTokenService.secret(env);
  if (!secret || !candidate) return false;
  const expected = Buffer.from(watermarkPreviewKey(secret));
  const given = Buffer.from(candidate);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export type WatermarkPreviewItem = WatermarkPreviewVideo & { cleanUrl: string; watermarkedUrl: string; expiresAt: string };

/** Signed master URLs for both versions of every preview video; null when HLS tokens are not configured. */
export function buildWatermarkPreview(env: NodeJS.ProcessEnv = process.env, nowMs = Date.now()): WatermarkPreviewItem[] | null {
  const secret = SelfHlsTokenService.secret(env);
  if (!secret) return null;
  const baseUrl = SelfHlsTokenService.baseUrl(env);
  return WATERMARK_PREVIEW_VIDEOS.map((v) => {
    const sign = (version: string) =>
      SelfHlsTokenService.sign({ videoId: v.videoId, version, secret, nowMs, ttlSeconds: WATERMARK_PREVIEW_TTL_SECONDS }, baseUrl);
    const watermarked = sign(WATERMARK_PREVIEW_VERSION);
    return { ...v, cleanUrl: sign(v.cleanVersion).masterUrl, watermarkedUrl: watermarked.masterUrl, expiresAt: watermarked.expiresAt.toISOString() };
  });
}
