/**
 * Real encodes with ffmpeg on short synthetic clips (lavfi): landscape with audio, portrait
 * 60 fps without audio, and an HLG-tagged (HDR) clip that must be tone-mapped, not rejected.
 *
 * Runs when ffmpeg/ffprobe are on PATH; the CI job "encode-smoke" installs them and sets
 * ENCODE_SMOKE=1, which turns a missing ffmpeg into a failure instead of a skip.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { encodeHls, probeSource } from '@/scripts/hls/encode-hls.mjs';
import { extractFirstFrame, firstFrameSources } from '@/scripts/hls/first-frame.mjs';

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0;
const required = process.env.ENCODE_SMOKE === '1';

if (required && !hasFfmpeg) throw new Error('ENCODE_SMOKE=1 but ffmpeg/ffprobe are not on PATH');

// HDR tone mapping needs zimg's zscale and ffmpeg's tonemap filter; distro/minimal ffmpeg builds may lack them.
const hasToneMapFilters =
  hasFfmpeg &&
  (() => {
    const filters = spawnSync('ffmpeg', ['-hide_banner', '-filters'], { encoding: 'utf8' }).stdout ?? '';
    return /\bzscale\b/.test(filters) && /\btonemap\b/.test(filters);
  })();

if (required && hasFfmpeg && !hasToneMapFilters) {
  throw new Error('ENCODE_SMOKE=1 but this ffmpeg has no zscale/tonemap filters (needed for HDR tone mapping)');
}
if (hasFfmpeg && !hasToneMapFilters) {
  console.warn('[encode-hls.ffmpeg] skipping the HLG tone-mapping test: this ffmpeg build has no zscale/tonemap filters');
}

// iPhone HDR clips are HEVC (10-bit, HLG). libx265 writes the HLG colour tags into the stream itself (x265-params), so this
// fixture is HDR on every build that has the encoder, unlike libx264 (see the test above).
const hasLibx265 =
  hasFfmpeg &&
  /\blibx265\b/.test(spawnSync('ffmpeg', ['-hide_banner', '-encoders'], { encoding: 'utf8' }).stdout ?? '');

const work = hasFfmpeg ? mkdtempSync(path.join(tmpdir(), 'encode-hls-')) : '';
afterAll(() => {
  if (work) rmSync(work, { recursive: true, force: true });
});

function makeClip(name: string, args: string[]): string {
  const file = path.join(work, name);
  execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args, file]);
  return file;
}

function probeStream(file: string) {
  const out = execFileSync('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', file], { encoding: 'utf8' });
  return JSON.parse(out).streams.find((s: { codec_type: string }) => s.codec_type === 'video');
}

const FAST = { preset: 'ultrafast', nice: 0 };

describe.skipIf(!hasFfmpeg)('encode-hls with real ffmpeg', () => {
  it('encodes a landscape clip with audio into a valid, aligned ladder with a poster', async () => {
    const src = makeClip('landscape.mp4', [
      '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=7',
      '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100:duration=7',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest',
    ]);
    const out = path.join(work, 'landscape');
    const { meta, issues } = await encodeHls({ input: src, out, opts: FAST });
    expect(issues).toEqual([]);
    const master = readFileSync(path.join(out, 'master.m3u8'), 'utf8');
    for (const rung of ['720p', '540p', '360p', '234p']) expect(master).toContain(`${rung}/index.m3u8`);
    expect(master).toContain('CLOSED-CAPTIONS=NONE');
    expect(master).toContain('mp4a.40.2');
    expect(statSync(path.join(out, 'poster.jpg')).size).toBeGreaterThan(1000);
    expect((meta as { rungs: unknown[] }).rungs).toHaveLength(4);
    // The player's cover (VIDEO-PIPELINE.md §11), framed like the top rung.
    expect((meta as { firstFrame?: string }).firstFrame).toBe('first-frame.jpg');
    const cover = probeStream(path.join(out, 'first-frame.jpg'));
    expect([cover.width, cover.height]).toEqual([1280, 720]);
  }, 180_000);

  it('the cover is the FIRST frame (not the poster moment), both from the source and from an existing rendition (backfill)', async () => {
    // White for the first 3 frames, then black: the first frame is white, the poster (10 % in) black.
    const src = makeClip('white-start.mp4', [
      '-f', 'lavfi', '-i', "color=c=black:size=1280x720:rate=30:duration=4,drawbox=x=0:y=0:w=iw:h=ih:color=white:t=fill:enable='lt(t,0.1)'",
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    ]);
    const out = path.join(work, 'white-start');
    const { issues } = await encodeHls({ input: src, out, opts: FAST });
    expect(issues).toEqual([]);
    const mean = (file: string) => {
      const px = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-i', file, '-frames:v', '1', '-vf', 'scale=64:36,format=gray', '-f', 'rawvideo', 'pipe:1']);
      return px.reduce((a, v) => a + v, 0) / px.length;
    };
    expect(mean(path.join(out, 'first-frame.jpg'))).toBeGreaterThan(200);
    expect(mean(path.join(out, 'poster.jpg'))).toBeLessThan(40);

    // Backfill path (scripts/ops/backfill-first-frame.ts): the top rendition's init + first segment, joined.
    const master = readFileSync(path.join(out, 'master.m3u8'), 'utf8');
    const picked = await firstFrameSources(master, (rel: string) => readFileSync(path.join(out, rel), 'utf8'));
    expect(picked.variant).toBe('720p/index.m3u8');
    const joined = path.join(work, 'white-start-joined.mp4');
    writeFileSync(joined, Buffer.concat([readFileSync(path.join(out, picked.init)), readFileSync(path.join(out, picked.segment))]));
    const fromRendition = path.join(work, 'white-start-backfill.jpg');
    await extractFirstFrame({ input: joined, outFile: fromRendition });
    expect(mean(fromRendition)).toBeGreaterThan(200);
    const probed = probeStream(fromRendition);
    expect([probed.width, probed.height]).toEqual([1280, 720]);
  }, 180_000);

  it('by default burns NO watermark (owner 2026-12-06: the mark is a player overlay) and says so in meta.json', async () => {
    // Black frames: any bright pixel anywhere can only be a watermark.
    const src = makeClip('black-clean.mp4', ['-f', 'lavfi', '-i', 'color=c=black:size=1280x720:rate=30:duration=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p']);
    const out = path.join(work, 'black-clean');
    const { meta, issues } = await encodeHls({ input: src, out, opts: FAST });
    expect(issues).toEqual([]);
    expect((meta as { watermark: unknown }).watermark).toBe(false);
    expect(JSON.parse(readFileSync(path.join(out, 'meta.json'), 'utf8')).watermark).toBe(false);
    const frame = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', path.join(out, '720p', 'index.m3u8'), '-frames:v', '1', '-vf', 'format=gray', '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 4 << 20 });
    expect(frame.length).toBe(1280 * 720);
    let brightest = 0;
    for (const v of frame) brightest = Math.max(brightest, v);
    expect(brightest).toBeLessThan(40);
  }, 180_000);

  it('with the legacy switch burns the watermark into the rungs but keeps the poster clean (owner 2026-12-03)', async () => {
    // Black frames: any bright pixel in the top-right corner can only be the watermark.
    const src = makeClip('black.mp4', ['-f', 'lavfi', '-i', 'color=c=black:size=1280x720:rate=30:duration=4', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p']);
    const out = path.join(work, 'black');
    const { meta, issues } = await encodeHls({ input: src, out, opts: FAST, watermark: true });
    expect(issues).toEqual([]);
    type Placement = { width: number; height: number; x: number; y: number };
    const wm = (meta as { watermark: { scale: number; placements: Record<string, Placement> } }).watermark;
    expect(wm.scale).toBe(0.0423);
    const at = wm.placements['720p'];
    // WWW.PAWELPERFECT.COM (owner 2026-12-05) with the letter height approved on 2026-12-04: 378 x 30 px at 720p, ~30 % wide
    expect(at).toMatchObject({ width: 378, height: 30 });
    expect(at.width / 1280).toBeGreaterThan(0.29);
    const brightest = (file: string, seek: string[] = [], box: Placement = at) =>
      Math.max(...execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', ...seek, '-i', file, '-frames:v', '1', '-vf', `crop=${box.width}:${box.height}:${box.x}:${box.y},format=gray`, '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1 << 20 }));
    const rung = path.join(out, '720p', 'index.m3u8');
    expect(brightest(rung, ['-ss', '1'])).toBeGreaterThan(100);
    // the burned letters really fill the long box: its left third is lit too ...
    expect(brightest(rung, ['-ss', '1'], { ...at, width: Math.floor(at.width / 3) })).toBeGreaterThan(100);
    // ... and nothing is drawn left of it
    expect(brightest(rung, ['-ss', '1'], { width: 200, height: at.height, x: at.x - 210, y: at.y })).toBeLessThan(40);
    expect(brightest(path.join(out, 'poster.jpg'))).toBeLessThan(40);
    // owner 2026-12-04: the VISIBLE letters 3 % of the short side from the top and the right edge (22 px at 720p)
    const corner = { width: 400, height: 80, x: 1280 - 400, y: 0 };
    const pixels = execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-ss', '1', '-i', rung, '-frames:v', '1', '-vf', `crop=${corner.width}:${corner.height}:${corner.x}:0,format=gray`, '-f', 'rawvideo', 'pipe:1'], { maxBuffer: 1 << 20 });
    let top = corner.height;
    let bottom = -1;
    let right = corner.width;
    for (let y = 0; y < corner.height; y++) {
      for (let x = 0; x < corner.width; x++) {
        if (pixels[y * corner.width + x] > 100) { top = Math.min(top, y); bottom = Math.max(bottom, y); right = Math.min(right, corner.width - 1 - x); }
      }
    }
    expect(Math.abs(top - 22)).toBeLessThanOrEqual(2);
    expect(Math.abs(right - 22)).toBeLessThanOrEqual(2);
    // the letters are as high as in the approved POLUTEK.COM mark: about 21 px at 720p
    expect(Math.abs(bottom - top + 1 - 21)).toBeLessThanOrEqual(2);
  }, 180_000);

  it('keeps the full width of a portrait 60 fps clip and halves the frame rate of small rungs', async () => {
    const src = makeClip('portrait.mp4', [
      '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=60:duration=7',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
    ]);
    const out = path.join(work, 'portrait');
    const { issues } = await encodeHls({ input: src, out, opts: FAST });
    expect(issues).toEqual([]);
    const top = probeStream(path.join(out, '720p', 'index.m3u8'));
    expect([top.width, top.height]).toEqual([720, 1280]);
    const master = readFileSync(path.join(out, 'master.m3u8'), 'utf8');
    expect(master).toMatch(/RESOLUTION=720x1280,FRAME-RATE=60\.000/);
    expect(master).toMatch(/RESOLUTION=234x416,FRAME-RATE=30\.000/);
    expect(master).not.toContain('mp4a');
  }, 180_000);

  it.skipIf(!hasToneMapFilters)('tone-maps an HLG (HDR) source to BT.709 SDR instead of rejecting it', async (ctx) => {
    const src = makeClip('hlg.mp4', [
      '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=3',
      '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
      '-color_primaries', 'bt2020', '-color_trc', 'arib-std-b67', '-colorspace', 'bt2020nc',
    ]);
    // Some libx264 builds (e.g. the distro ffmpeg 8 on Ubuntu) silently drop the HLG colour tags, so the fixture itself is not
    // HDR there. That says nothing about the encoder under test: skip instead of failing.
    if (!(await probeSource(src)).hdr) {
      console.warn('[encode-hls.ffmpeg] skipping the HLG tone-mapping test: this libx264 build does not write the HLG colour tags');
      ctx.skip();
    }
    expect((await probeSource(src)).hdr).toBe(true);
    const out = path.join(work, 'hlg');
    const { issues } = await encodeHls({ input: src, out, opts: FAST });
    expect(issues).toEqual([]);
    const top = probeStream(path.join(out, '720p', 'index.m3u8'));
    expect(top.color_transfer).toBe('bt709');
    expect(top.color_primaries).toBe('bt709');
  }, 180_000);


  it.skipIf(!hasToneMapFilters || !hasLibx265)('tone-maps a 10-bit HEVC HLG source (libx265, like an iPhone clip) to 8-bit BT.709 SDR', async () => {
    const src = makeClip('hlg-hevc.mp4', [
      '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=25:duration=3',
      '-c:v', 'libx265', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p10le',
      '-x265-params', 'log-level=error:colorprim=bt2020:transfer=arib-std-b67:colormatrix=bt2020nc',
      '-tag:v', 'hvc1',
    ]);
    const input = probeStream(src);
    expect(input.codec_name).toBe('hevc');
    expect(input.color_transfer).toBe('arib-std-b67');
    expect((await probeSource(src)).hdr).toBe(true);

    const out = path.join(work, 'hlg-hevc');
    const { issues } = await encodeHls({ input: src, out, opts: FAST });
    expect(issues).toEqual([]);
    const top = probeStream(path.join(out, '720p', 'index.m3u8'));
    expect(top.codec_name).toBe('h264');
    expect(top.pix_fmt).toBe('yuv420p');
    expect(top.color_transfer).toBe('bt709');
    expect(top.color_primaries).toBe('bt709');
    expect(top.color_space).toBe('bt709');
  }, 180_000);
});
