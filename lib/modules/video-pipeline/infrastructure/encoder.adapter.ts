import { clampWatermarkOpacity, clampWatermarkScale, encodeHls, probeSource, WATERMARK_DEFAULTS } from "@/scripts/hls/encode-hls.mjs";
import type { EncodeOutcome, ProcessorPorts, SourceProbe } from "../application/process-encode-job";

export interface EncoderSettings {
  preset: string;
  nice: number;
  /**
   * Legacy burned-in "WWW.PAWELPERFECT.COM" watermark in every rendition (docs/operations/VIDEO-PIPELINE.md "Znak wodny");
   * null = off, which is the default since 2026-12-06 (the mark is a player overlay, components/player/PlayerWatermark.tsx).
   * heightPerShortSide = the mark's height (so the letter size) as a share of the rendition's short side (the size knob).
   */
  watermark: { opacity: number; heightPerShortSide: number } | null;
}

const ALLOWED_PRESETS = new Set(["ultrafast", "superfast", "veryfast", "faster", "fast", "medium", "slow", "slower"]);

/**
 * HLS_WATERMARK_ENABLED: "1" / "true" / "yes" / "on" turns the legacy burned-in watermark ON; anything else, including
 * unset, keeps it OFF (default since 2026-12-06, owner's decision: the mark is an overlay in the player). The former
 * HLS_WATERMARK switch (default on, "off" = off) is no longer read. HLS_WATERMARK_OPACITY: 0.1..1 (default 0.5).
 * HLS_WATERMARK_SCALE: height of the mark as a share of the rendition's short side, 0.015..0.067 (default 0.0423, 46 px
 * at 1080p); garbage = default. Both knobs only matter when the watermark is enabled.
 */
export function readWatermarkSetting(env: NodeJS.ProcessEnv = process.env): EncoderSettings["watermark"] {
  const flag = (env.HLS_WATERMARK_ENABLED ?? "").trim().toLowerCase();
  if (!["1", "true", "yes", "on"].includes(flag)) return null;
  return {
    opacity: clampWatermarkOpacity(env.HLS_WATERMARK_OPACITY, WATERMARK_DEFAULTS.opacity),
    heightPerShortSide: clampWatermarkScale(env.HLS_WATERMARK_SCALE, WATERMARK_DEFAULTS.heightPerShortSide),
  };
}

export function readEncoderSettings(env: NodeJS.ProcessEnv = process.env): EncoderSettings {
  const preset = env.HLS_PRESET && ALLOWED_PRESETS.has(env.HLS_PRESET) ? env.HLS_PRESET : "slow";
  const nice = Number.isFinite(Number(env.HLS_NICE)) ? Math.min(19, Math.max(0, Number(env.HLS_NICE))) : 10;
  return { preset, nice, watermark: readWatermarkSetting(env) };
}

/** Real encoder: scripts/hls/encode-hls.mjs run as a library (no shell, no temp scripts). */
export function createEncoder(settings: EncoderSettings = readEncoderSettings()): ProcessorPorts["encoder"] {
  return {
    async probe(file: string, signal?: AbortSignal): Promise<SourceProbe> {
      const info = await probeSource(file, { signal });
      return {
        width: info.width,
        height: info.height,
        duration: info.duration,
        hdr: info.hdr,
        hasAudio: info.hasAudio,
        videoCodec: info.videoCodec,
        sizeBytes: info.sizeBytes,
      };
    },
    async encode({ input, out, signal, onProgress }): Promise<EncodeOutcome> {
      const result = await encodeHls({
        input,
        out,
        opts: { preset: settings.preset, nice: settings.nice },
        watermark: settings.watermark,
        signal,
        onProgress: (p: { overall: number; step: string; name: string }) => onProgress(p),
      });
      return { meta: result.meta, issues: result.issues };
    },
  };
}
