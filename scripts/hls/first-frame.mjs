/**
 * First-frame cover from an EXISTING HLS output (docs/operations/VIDEO-PIPELINE.md §11): used by the one-off
 * backfill (scripts/ops/backfill-first-frame.ts) for versions encoded before the encoder wrote first-frame.jpg.
 *
 * The frame is taken from the top rendition itself (its init segment + first media segment, joined into one
 * fragmented MP4), so the cover is exactly the frame the viewer sees when playback starts: same framing, same
 * colours, and, for the few versions that still carry the legacy burned-in watermark, the same mark. New encodes
 * take it from the clean source instead (buildFirstFrameArgs in encode-hls.mjs).
 *
 * Pure helpers (tested) + one ffmpeg call. Zero npm dependencies.
 */
import { parseMediaPlaylist, run } from './encode-hls.mjs';

/**
 * The top variant of a master playlist: highest RESOLUTION (pixel count), then highest BANDWIDTH.
 * Returns its relative URI, or null when the playlist lists none.
 */
export function pickTopVariant(masterText) {
  const lines = String(masterText).split(/\r?\n/).map((l) => l.trim());
  let best = null;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.startsWith('#EXT-X-STREAM-INF:')) continue;
    const uri = lines.slice(i + 1).find((l) => l && !l.startsWith('#'));
    if (!uri) continue;
    const res = /RESOLUTION=(\d+)x(\d+)/.exec(line);
    const pixels = res ? Number(res[1]) * Number(res[2]) : 0;
    const bw = Number(/(?:^|[:,])BANDWIDTH=(\d+)/.exec(line)?.[1] ?? 0);
    if (!best || pixels > best.pixels || (pixels === best.pixels && bw > best.bw)) best = { uri, pixels, bw };
  }
  return best?.uri ?? null;
}

/** Joins a relative URI to the folder of the playlist it came from ("720p/index.m3u8" + "init.mp4" -> "720p/init.mp4"). */
export function resolveRelative(playlistPath, uri) {
  if (/^[a-z]+:\/\//i.test(uri) || uri.startsWith('/') || uri.split('/').includes('..')) {
    throw new Error(`unexpected URI in playlist: ${uri}`);
  }
  const dir = playlistPath.includes('/') ? playlistPath.slice(0, playlistPath.lastIndexOf('/') + 1) : '';
  return `${dir}${uri}`;
}

/**
 * Relative paths (inside the HLS output) of the two files the first frame is decoded from:
 * the top rendition's init segment and its first media segment.
 */
export async function firstFrameSources(masterText, readPlaylist) {
  const variant = pickTopVariant(masterText);
  if (!variant) throw new Error('master playlist lists no variants');
  const parsed = parseMediaPlaylist(await readPlaylist(variant));
  if (!parsed.initUri) throw new Error(`${variant}: no EXT-X-MAP init segment`);
  if (parsed.segments.length === 0) throw new Error(`${variant}: no segments`);
  return { variant, init: resolveRelative(variant, parsed.initUri), segment: resolveRelative(variant, parsed.segments[0].uri) };
}

/**
 * ffmpeg arguments: the first decoded video frame of `input` (init + first segment joined) as a JPEG, capped at
 * 1280 px like the encoder's cover, in the same quality (q 2).
 */
export function buildFirstFrameFromSegmentArgs({ input, outFile }) {
  return [
    '-hide_banner', '-nostdin', '-y', '-i', input, '-map', '0:v:0', '-frames:v', '1', '-an',
    '-vf', "scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
    '-q:v', '2', outFile,
  ];
}

/**
 * Runs ffmpeg on a local joined file; resolves when `outFile` is written.
 * @param {{ input: string, outFile: string, signal?: AbortSignal }} options
 */
export async function extractFirstFrame({ input, outFile, signal = undefined }) {
  await run('ffmpeg', buildFirstFrameFromSegmentArgs({ input, outFile }), { signal, timeoutMs: 60_000 });
}
