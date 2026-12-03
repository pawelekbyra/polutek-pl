/**
 * Burned-in "POLUTEK.COM" watermark (scripts/hls/encode-hls.mjs, docs/operations/VIDEO-PIPELINE.md "Znak wodny"):
 * size and position in every rung, the ffmpeg filter graph and arguments, the on/off switch and the committed asset.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildEncodeArgs,
  buildPosterArgs,
  clampWatermarkOpacity,
  DEFAULTS,
  parseArgs,
  planLadder,
  pngSize,
  resolveWatermark,
  WATERMARK_DEFAULTS,
  watermarkPlacement,
} from '@/scripts/hls/encode-hls.mjs';
import { buildWatermarkSvg } from '@/scripts/brand/generate-watermark.mjs';
import { readEncoderSettings, readWatermarkSetting } from '@/lib/modules/video-pipeline/infrastructure/encoder.adapter';

const ASSETS = path.resolve('scripts/hls/assets');
const PNG = readFileSync(path.join(ASSETS, 'watermark-polutek-com.png'));
const { width: PNG_W, height: PNG_H } = pngSize(PNG);
const ASPECT = PNG_W / PNG_H;

type Rung = { name: string; width: number; height: number };
type Placement = { width: number; height: number; x: number; y: number };
const place = (r: { width: number; height: number }): Placement => watermarkPlacement(r.width, r.height, ASPECT);

describe('watermark asset', () => {
  it('is the generator output: one wide PNG (1200 px) with the SVG proportions', () => {
    const { svg, width, height } = buildWatermarkSvg();
    expect(readFileSync(path.join(ASSETS, 'watermark-polutek-com.svg'), 'utf8').replace(/\r\n/g, '\n')).toBe(svg);
    expect(PNG_W).toBe(1200);
    expect(Math.abs(ASPECT - width / height) / (width / height)).toBeLessThan(0.01);
    expect(svg).toContain('<title>POLUTEK.COM</title>');
    expect(svg).not.toContain('<text'); // pure geometry, no font on the encoder
  });

  it('reads PNG sizes from the header and refuses other files', () => {
    expect(pngSize(PNG)).toEqual({ width: 1200, height: PNG_H });
    expect(() => pngSize(Buffer.from('GIF89a not a png at all......'))).toThrow(/not a PNG/);
  });
});

describe('watermarkPlacement', () => {
  it('puts the mark in the top-right corner of every 16:9 rung, the same visual size in each (234p has a floor)', () => {
    const ladder = planLadder(1920, 1080) as Rung[];
    expect(ladder.map((r) => r.name)).toEqual(['1080p', '720p', '540p', '360p', '234p']);
    const got = Object.fromEntries(ladder.map((r) => [r.name, place(r)]));
    expect(got).toEqual({
      '1080p': { width: 202, height: 30, x: 1682, y: 36 },
      '720p': { width: 135, height: 20, x: 1120, y: 24 },
      '540p': { width: 101, height: 15, x: 840, y: 18 },
      '360p': { width: 67, height: 10, x: 560, y: 12 },
      '234p': { width: 61, height: 9, x: 346, y: 8 },
    });
    for (const r of ladder) {
      const p = got[r.name];
      // inside the frame, never touching an edge, top-right: right margin = top margin (+1 px for even offsets)
      expect(p.x).toBeGreaterThan(r.width / 2);
      expect(p.x + p.width).toBeLessThan(r.width);
      expect(Math.abs(r.width - (p.x + p.width) - p.y)).toBeLessThanOrEqual(1);
      expect(p.x % 2).toBe(0);
      expect(p.y % 2).toBe(0);
      // the image keeps its proportions (within the rounding of a few-pixel-high mark)
      expect(Math.abs(p.width / p.height - ASPECT) / ASPECT).toBeLessThan(0.06);
      // 8-12 % of the frame width (the research range); only the lowest rung is allowed a little more to stay readable
      const share = p.width / r.width;
      if (r.name === '234p') expect(share).toBeLessThan(0.16);
      else expect(share).toBeGreaterThan(0.1);
      if (r.name !== '234p') expect(share).toBeLessThan(0.11);
    }
  });

  it('sizes from the short side, so portrait and cinema frames get the same mark as 16:9', () => {
    const portrait = planLadder(1080, 1920) as Rung[];
    expect(place(portrait[0])).toEqual({ width: 202, height: 30, x: 842, y: 36 });
    const cinema = planLadder(1920, 804) as Rung[];
    expect(place(cinema[0])).toEqual({ width: 155, height: 23, x: 1736, y: 28 });
    for (const r of [...portrait, ...cinema]) {
      const p = place(r);
      expect(p.x + p.width).toBeLessThan(r.width);
      expect(p.y + p.height).toBeLessThan(r.height / 4);
    }
  });

  it('never covers more than 30 % of a tiny frame and rejects nonsense sizes', () => {
    expect(place({ width: 100, height: 100 }).width).toBeLessThanOrEqual(30);
    expect(() => watermarkPlacement(0, 1080, ASPECT)).toThrow();
    expect(() => watermarkPlacement(1920, 1080, 0)).toThrow();
  });
});

describe('watermark in the ffmpeg command', () => {
  const encodeArgs = (watermark: unknown) =>
    buildEncodeArgs({
      input: 'in.mp4', ladder: planLadder(1920, 1080), frameRate: 60, interlaced: false,
      color: { transfer: 'bt709', primaries: 'bt709', matrix: 'bt709' }, hasAudio: true, loudness: null,
      opts: DEFAULTS, outDir: 'o', watermark: watermark as never,
    }) as string[];
  const wm = { ...WATERMARK_DEFAULTS, file: '/app/scripts/hls/assets/watermark-polutek-com.png', opacity: 0.5, aspect: ASPECT };

  it('adds the PNG as the second input and overlays it in every rung after that rung is scaled', () => {
    const args = encodeArgs(wm);
    expect(args.filter((a) => a === '-i')).toHaveLength(2);
    expect(args.slice(0, 8)).toEqual(['-hide_banner', '-nostdin', '-y', '-i', 'in.mp4', '-i', wm.file, '-filter_complex']);
    const graph = args[args.indexOf('-filter_complex') + 1];
    // source still decoded once; the logo's alpha is scaled once (overlay itself has no opacity option)
    expect(graph).toContain('[0:v:0]fps=60,split=5[s0][s1][s2][s3][s4]');
    expect(graph).toContain('[1:v:0]format=rgba,colorchannelmixer=aa=0.5,split=5[w0][w1][w2][w3][w4]');
    expect(graph.match(/overlay=/g)).toHaveLength(5);
    expect(graph).toContain('[s0]scale=1920:1080:flags=lanczos,setsar=1,format=yuv420p[b0]');
    expect(graph).toContain('[w0]scale=202:30:flags=lanczos[m0]');
    expect(graph).toContain('[b0][m0]overlay=x=1682:y=36:eof_action=repeat:format=yuv420,format=yuv420p[v0]');
    expect(graph).toContain('[s4]fps=30,scale=416:234:flags=lanczos,setsar=1,format=yuv420p[b4]');
    expect(graph).toContain('[w4]scale=61:9:flags=lanczos[m4]');
    expect(graph).toContain('[b4][m4]overlay=x=346:y=8:eof_action=repeat:format=yuv420,format=yuv420p[v4]');
    // every rung output exists exactly once and is mapped; audio still comes from the source
    for (let i = 0; i < 5; i++) {
      expect(graph.split(`[v${i}]`)).toHaveLength(2);
      expect(args.join(' ')).toContain(`-map [v${i}] -map [a${i}]`);
    }
    expect(graph).toContain('[0:a:0]');
    expect(graph).not.toContain('[1:a');
  });

  it('honours the opacity and leaves the command untouched when the watermark is off', () => {
    expect(encodeArgs({ ...wm, opacity: 0.35 })[encodeArgs(wm).indexOf('-filter_complex') + 1]).toContain('colorchannelmixer=aa=0.35');
    const off = encodeArgs(null);
    expect(off.filter((a) => a === '-i')).toHaveLength(1);
    expect(off.join(' ')).not.toContain('overlay');
    expect(off.join(' ')).not.toContain('watermark');
  });

  it('resolves the option: default on with the committed PNG, null/false off, overrides kept', async () => {
    const on = await resolveWatermark(undefined);
    expect(on?.file).toBe(WATERMARK_DEFAULTS.file);
    expect(on?.opacity).toBe(0.5);
    expect(on?.aspect).toBeCloseTo(ASPECT, 6);
    expect(await resolveWatermark(null)).toBeNull();
    expect(await resolveWatermark(false)).toBeNull();
    expect((await resolveWatermark({ opacity: 0.3 }))?.opacity).toBe(0.3);
    expect((await resolveWatermark({ opacity: 7 }))?.opacity).toBe(1);
    await expect(resolveWatermark({ file: path.join(ASSETS, 'watermark-polutek-com.svg') })).rejects.toThrow(/not a PNG/);
  });

  it('clamps the opacity to 0.1..1 and falls back on garbage', () => {
    expect(clampWatermarkOpacity('0.4')).toBe(0.4);
    expect(clampWatermarkOpacity('0')).toBe(0.1);
    expect(clampWatermarkOpacity('2')).toBe(1);
    expect(clampWatermarkOpacity('abc')).toBe(0.5);
    expect(clampWatermarkOpacity(undefined)).toBe(0.5);
    expect(clampWatermarkOpacity('')).toBe(0.5);
  });

  const cli = (argv: string[]) => parseArgs(argv) as { watermark?: unknown };
  it('has CLI switches', () => {
    expect(cli(['--input', 'a', '--out', 'b']).watermark).toBeUndefined();
    expect(cli(['--no-watermark']).watermark).toBeNull();
    expect(cli(['--watermark-opacity', '0.3']).watermark).toEqual({ opacity: 0.3 });
  });
});

describe('poster without the watermark (owner 2026-12-03: posters and thumbnails never carry it)', () => {
  const top = planLadder(1920, 1080)[0];
  const args = (over: Record<string, unknown> = {}) =>
    buildPosterArgs({ input: 'in.mp4', seconds: 2.5, top, interlaced: false, color: { transfer: 'bt709' }, outFile: 'o/poster.jpg', ...over }) as string[];

  it('reads the clean source (one input, no PNG, no overlay), not an encoded rung', () => {
    const a = args();
    expect(a.filter((x) => x === '-i')).toHaveLength(1);
    expect(a[a.indexOf('-i') + 1]).toBe('in.mp4');
    expect(a.join(' ')).not.toMatch(/overlay|watermark|\.png|\.m3u8/);
    expect(a.slice(a.indexOf('-ss'), a.indexOf('-ss') + 2)).toEqual(['-ss', '2.50']);
    expect(a.slice(-3)).toEqual(['-q:v', '3', 'o/poster.jpg']);
  });

  it('frames it like the top rung (same scale, SAR 1) and caps it at 1280 px', () => {
    const vf = args()[args().indexOf('-vf') + 1];
    expect(vf).toBe("scale=1920:1080:flags=lanczos,setsar=1,scale='min(1280,iw)':'min(1280,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2");
  });

  it('de-interlaces and tone-maps like the ladder', () => {
    const vf = args({ interlaced: true, color: { transfer: 'arib-std-b67', primaries: 'bt2020', matrix: 'bt2020nc' } })[args().indexOf('-vf') + 1];
    expect(vf.startsWith('bwdif=mode=send_frame,zscale=w=1920:h=1080')).toBe(true);
    expect(vf).toContain('tonemap=tonemap=hable');
  });
});

describe('worker setting (HLS_WATERMARK, HLS_WATERMARK_OPACITY)', () => {
  it('is on by default and only an explicit "off" turns it off', () => {
    expect(readWatermarkSetting({} as unknown as NodeJS.ProcessEnv)).toEqual({ opacity: 0.5 });
    for (const off of ['off', 'OFF ', '0', 'false', 'no']) expect(readWatermarkSetting({ HLS_WATERMARK: off } as unknown as NodeJS.ProcessEnv)).toBeNull();
    for (const on of ['on', '1', 'yes', 'banana', '']) expect(readWatermarkSetting({ HLS_WATERMARK: on } as unknown as NodeJS.ProcessEnv)).toEqual({ opacity: 0.5 });
    expect(readWatermarkSetting({ HLS_WATERMARK_OPACITY: '0.35' } as unknown as NodeJS.ProcessEnv)).toEqual({ opacity: 0.35 });
    expect(readEncoderSettings({} as unknown as NodeJS.ProcessEnv)).toEqual({ preset: 'slow', nice: 10, watermark: { opacity: 0.5 } });
  });
});
