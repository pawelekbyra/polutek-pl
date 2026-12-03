import { describe, expect, it } from "vitest";
import {
  buildWatermarkPreview,
  isWatermarkPreviewKey,
  WATERMARK_PREVIEW_VERSION,
  WATERMARK_PREVIEW_VIDEOS,
  watermarkPreviewKey,
} from "@/lib/modules/playback";
import robots from "@/app/robots";

const SECRET = "x".repeat(40);
const env = { HLS_TOKEN_SECRET: SECRET } as unknown as NodeJS.ProcessEnv;

describe("watermark preview (temporary owner page /podglad-znaku)", () => {
  it("accepts only the key derived from the HLS secret", () => {
    const key = watermarkPreviewKey(SECRET);
    expect(key).toHaveLength(32);
    expect(isWatermarkPreviewKey(key, env)).toBe(true);
    expect(isWatermarkPreviewKey(key.slice(0, 31) + (key.endsWith("A") ? "B" : "A"), env)).toBe(false);
    expect(isWatermarkPreviewKey(undefined, env)).toBe(false);
    expect(isWatermarkPreviewKey("short", env)).toBe(false);
    expect(isWatermarkPreviewKey(key, {} as NodeJS.ProcessEnv)).toBe(false);
    expect(watermarkPreviewKey(SECRET)).not.toBe(watermarkPreviewKey("y".repeat(40)));
  });

  it("signs ordinary protected HLS tokens for the live version and the watermarked preview version", () => {
    const nowMs = Date.UTC(2026, 11, 3, 12);
    const items = buildWatermarkPreview(env, nowMs);
    expect(items).toHaveLength(WATERMARK_PREVIEW_VIDEOS.length);
    for (const item of items ?? []) {
      expect(item.watermarkedUrl).toMatch(new RegExp(`^https://video\\.pawelperfect\\.com/h/\\d+\\.[A-Za-z0-9_-]+/${item.videoId}/${WATERMARK_PREVIEW_VERSION}/master\\.m3u8$`));
      expect(item.cleanUrl).toContain(`/${item.videoId}/${item.cleanVersion}/master.m3u8`);
      expect(item.cleanUrl).not.toContain(".pub/");
      expect(Date.parse(item.expiresAt) - nowMs).toBe(6 * 60 * 60 * 1000);
    }
    expect(buildWatermarkPreview({} as NodeJS.ProcessEnv)).toBeNull();
  });

  it("is kept out of robots", () => {
    const rules = robots().rules as { disallow: string[] };
    expect(rules.disallow).toContain("/podglad-znaku");
  });
});
