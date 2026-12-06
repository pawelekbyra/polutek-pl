/**
 * Legacy burned-in "WWW.PAWELPERFECT.COM" watermark (scripts/hls/encode-hls.mjs, docs/operations/VIDEO-PIPELINE.md "Znak wodny"):
 * OFF by default since 2026-12-06 (the mark is a player overlay); behind the switch it keeps its size and position in every
 * rung, the ffmpeg filter graph and arguments. Also: the on/off switch and the committed asset.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildEncodeArgs,
  buildPosterArgs,
  clampWatermarkOpacity,
  clampWatermarkScale,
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
const PNG = readFileSync(path.join(ASSETS, 'watermark.png'));
const { width: PNG_W, height: PNG_H } = pngSize(PNG);
const ASPECT = PNG_W / PNG_H;

type Rung = { name: string; width: number; height: number };
type Placement = { width: number; height: number; x: number; y: number };
const place = (r: { width: number; height: number }): Placement => watermarkPlacement(r.width, r.height, ASPECT);
/**
 * Gap between the VISIBLE letters and the top / right edge (the PNG has halo room around the letters). The gaps are
 * fractional (the inset scales with the mark), so they are compared with a 1 px tolerance plus float noise.
 */
const visibleGaps = (r: { width: number }, p: Placement) => {
  const inset = p.height * WATERMARK_DEFAULTS.letterInsetPerHeight;
  return { top: p.y + inset, right: r.width - (p.x + p.width) + inset };
};

describe('watermark asset', () => {
  it('is the generator output: one wide PNG (178 px high) with the SVG proportions', () => {
    const { svg, width, height } = buildWatermarkSvg();
    expect(readFileSync(path.join(ASSETS, 'watermark.svg'), 'utf8').replace(/\r\n/g, '\n')).toBe(svg);
    expect(PNG_H).toBe(178);
    expect(Math.abs(ASPECT - width / height) / (width / height)).toBeLessThan(0.01);
    // owner 2026-12-05: the mark reads WWW.PAWELPERFECT.COM (was POLUTEK.COM)
    expect(svg).toContain('<title>WWW.PAWELPERFECT.COM</title>');
    expect(svg).not.toContain('POLUTEK');
    // a long, low strip: about 12.6 : 1
    expect(ASPECT).toBeGreaterThan(12);
    expect(ASPECT).toBeLessThan(13.2);
    expect(svg).not.toContain('<text'); // pure geometry, no font on the encoder
  });

  it('reads PNG sizes from the header and refuses other files', () => {
    expect(pngSize(PNG)).toEqual({ width: PNG_W, height: 178 });
    expect(() => pngSize(Buffer.from('GIF89a not a png at all......'))).toThrow(/not a PNG/);
  });

  it('has the white letters letterInsetPerHeight inside the image on every side (halo room, used for the corner gap)', async () => {
    const { default: sharp } = await import('sharp');
    const { data, info } = await sharp(PNG).raw().toBuffer({ resolveWithObject: true });
    let x0 = info.width, y0 = info.height, x1 = -1, y1 = -1;
    for (let y = 0; y < info.height; y++) {
      for (let x = 0; x < info.width; x++) {
        const i = (y * info.width + x) * info.channels;
        if (data[i + 3] > 200 && data[i] > 200) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
      }
    }
    const expected = WATERMARK_DEFAULTS.letterInsetPerHeight * info.height;
    for (const inset of [y0, x0, info.width - 1 - x1, info.height - 1 - y1]) expect(Math.abs(inset - expected)).toBeLessThanOrEqual(1);
  });
});

describe('watermarkPlacement', () => {
  it('puts the mark in the top-right corner of every 16:9 rung, the same visual size in each (234p has a floor)', () => {
    const ladder = planLadder(1920, 1080) as Rung[];
    expect(ladder.map((r) => r.name)).toEqual(['1080p', '720p', '540p', '360p', '234p']);
    const got = Object.fromEntries(ladder.map((r) => [r.name, place(r)]));
    expect(got).toEqual({
      '1080p': { width: 580, height: 46, x: 1314, y: 26 },
      '720p': { width: 378, height: 30, x: 884, y: 18 },
      '540p': { width: 290, height: 23, x: 658, y: 12 },
      '360p': { width: 189, height: 15, x: 442, y: 8 },
      '234p': { width: 126, height: 10, x: 284, y: 6 },
    });
    // owner 2026-12-04: the letters 3 % of the short side from the corner (min 8 px), the same from top and right
    // (55 px was too far, 1.6 % / 17 px looked glued to the edge in the player's rounded frame)
    const wanted = { '1080p': 32, '720p': 22, '540p': 16, '360p': 11, '234p': 8 } as Record<string, number>;
    for (const r of ladder) {
      const p = got[r.name];
      const gap = visibleGaps(r, p);
      expect(Math.abs(gap.top - wanted[r.name])).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.abs(gap.right - wanted[r.name])).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.abs(gap.top - gap.right)).toBeLessThanOrEqual(1 + 1e-9);
      // inside the frame, top-right
      expect(p.x).toBeGreaterThan(r.width / 2);
      expect(p.x + p.width).toBeLessThan(r.width);
      expect(p.x % 2).toBe(0);
      expect(p.y % 2).toBe(0);
      // the image keeps its proportions (within the rounding of a few-pixel-high mark)
      expect(Math.abs(p.width / p.height - ASPECT) / ASPECT).toBeLessThan(0.06);
      // the same height as the POLUTEK.COM mark the owner approved on 2026-12-04 (46 px at 1080p), so the longer text is
      // about 30 % of a 16:9 frame's width in EVERY rung, 234p included
      const share = p.width / r.width;
      expect(share).toBeGreaterThan(0.29);
      expect(share).toBeLessThan(0.31);
      // readable even in 234p: at least 10 px high; and it stays a corner mark (top 1/10 of the frame)
      expect(p.height).toBeGreaterThanOrEqual(10);
      expect(p.y + p.height).toBeLessThan(r.height / 10 + 1);
    }
  });

  it('sizes from the short side; a portrait frame caps the width at 45 % and only then shrinks the mark', () => {
    const portrait = planLadder(1080, 1920) as Rung[];
    // 46 px high would be 580 px = 54 % of a 1080 px wide frame: capped to 45 %, so 38 px high
    expect(place(portrait[0])).toEqual({ width: 479, height: 38, x: 574, y: 26 });
    const cinema = planLadder(1920, 804) as Rung[];
    expect(place(cinema[0])).toEqual({ width: 429, height: 34, x: 1472, y: 18 });
    for (const r of [...portrait, ...cinema]) {
      const p = place(r);
      expect(p.x + p.width).toBeLessThan(r.width);
      expect(p.width).toBeLessThanOrEqual(r.width * 0.45);
      expect(p.y + p.height).toBeLessThan(r.height / 4);
      // the corner gap stays 3 % of the short side (min 8 px) even for a capped mark
      const gap = visibleGaps(r, p);
      const wanted = Math.max(8, Math.round(Math.min(r.width, r.height) * 0.03));
      expect(Math.abs(gap.top - wanted)).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.abs(gap.right - wanted)).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('has one size knob (heightPerShortSide, the letter size); the visible corner gap does not depend on it', () => {
    // the height of the approved POLUTEK.COM mark: 28.5 % of the short side wide at 1200 x 178 px
    expect(WATERMARK_DEFAULTS.heightPerShortSide).toBeCloseTo((0.285 * 178) / 1200, 4);
    const frame = { width: 1920, height: 1080 };
    const at = (scale: number) => watermarkPlacement(1920, 1080, ASPECT, { ...WATERMARK_DEFAULTS, heightPerShortSide: scale });
    expect(at(0.0423)).toEqual(place(frame));
    expect(at(0.028)).toMatchObject({ height: 30 });
    const small = at(0.02);
    const big = at(0.04);
    expect(big.height).toBeGreaterThan(small.height * 1.9);
    for (const p of [small, big]) {
      expect(Math.abs(visibleGaps(frame, p).top - 32)).toBeLessThanOrEqual(1 + 1e-9);
      expect(Math.abs(visibleGaps(frame, p).right - 32)).toBeLessThanOrEqual(1 + 1e-9);
    }
    // the 45 % cap still holds for a large knob on a 16:9 frame
    expect(at(0.067).width).toBeLessThanOrEqual(1920 * 0.45);
  });

  it('never covers more than 45 % of a tiny frame and rejects nonsense sizes', () => {
    expect(place({ width: 100, height: 100 }).width).toBeLessThanOrEqual(45);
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
  const wm = { ...WATERMARK_DEFAULTS, file: '/app/scripts/hls/assets/watermark.png', opacity: 0.5, aspect: ASPECT };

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
    expect(graph).toContain('[w0]scale=580:46:flags=lanczos[m0]');
    expect(graph).toContain('[b0][m0]overlay=x=1314:y=26:eof_action=repeat:format=yuv420,format=yuv420p[v0]');
    expect(graph).toContain('[s4]fps=30,scale=416:234:flags=lanczos,setsar=1,format=yuv420p[b4]');
    expect(graph).toContain('[w4]scale=126:10:flags=lanczos[m4]');
    expect(graph).toContain('[b4][m4]overlay=x=284:y=6:eof_action=repeat:format=yuv420,format=yuv420p[v4]');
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

  it('resolves the option: default OFF (undefined/null/false), true = the committed PNG, overrides turn it on', async () => {
    expect(await resolveWatermark(undefined)).toBeNull();
    const on = await resolveWatermark(true);
    expect(on?.file).toBe(WATERMARK_DEFAULTS.file);
    expect(on?.opacity).toBe(0.5);
    expect(on?.aspect).toBeCloseTo(ASPECT, 6);
    expect(await resolveWatermark(null)).toBeNull();
    expect(await resolveWatermark(false)).toBeNull();
    expect((await resolveWatermark({ opacity: 0.3 }))?.opacity).toBe(0.3);
    expect((await resolveWatermark({ opacity: 7 }))?.opacity).toBe(1);
    expect(on?.heightPerShortSide).toBe(0.0423);
    expect((await resolveWatermark({ heightPerShortSide: 0.03 }))?.heightPerShortSide).toBe(0.03);
    expect((await resolveWatermark({ heightPerShortSide: 5 }))?.heightPerShortSide).toBe(0.067);
    await expect(resolveWatermark({ file: path.join(ASSETS, 'watermark.svg') })).rejects.toThrow(/not a PNG/);
  });

  it('clamps the opacity to 0.1..1 and falls back on garbage', () => {
    expect(clampWatermarkOpacity('0.4')).toBe(0.4);
    expect(clampWatermarkOpacity('0')).toBe(0.1);
    expect(clampWatermarkOpacity('2')).toBe(1);
    expect(clampWatermarkOpacity('abc')).toBe(0.5);
    expect(clampWatermarkOpacity(undefined)).toBe(0.5);
    expect(clampWatermarkOpacity('')).toBe(0.5);
  });

  it('clamps the size knob to 0.015..0.067 and falls back on garbage', () => {
    expect(clampWatermarkScale('0.03')).toBe(0.03);
    expect(clampWatermarkScale('0.001')).toBe(0.015);
    expect(clampWatermarkScale('0.285')).toBe(0.067); // the old width-based value cannot blow the mark up
    expect(clampWatermarkScale('big')).toBe(0.0423);
    expect(clampWatermarkScale(undefined)).toBe(0.0423);
    expect(clampWatermarkScale('')).toBe(0.0423);
  });

  const cli = (argv: string[]) => parseArgs(argv) as { watermark?: unknown };
  it('has CLI switches (no flag = no watermark; --watermark = the legacy burned-in mark)', () => {
    expect(cli(['--input', 'a', '--out', 'b']).watermark).toBeUndefined();
    expect(cli(['--watermark']).watermark).toBe(true);
    expect(cli(['--watermark', '--no-watermark']).watermark).toBeNull();
    expect(cli(['--no-watermark']).watermark).toBeNull();
    expect(cli(['--watermark-opacity', '0.3', '--watermark']).watermark).toEqual({ opacity: 0.3 });
    expect(cli(['--watermark-opacity', '0.3']).watermark).toEqual({ opacity: 0.3 });
    expect(cli(['--watermark-scale', '0.03']).watermark).toEqual({ heightPerShortSide: 0.03 });
    expect(cli(['--watermark-opacity', '0.4', '--watermark-scale', '9']).watermark).toEqual({ opacity: 0.4, heightPerShortSide: 0.067 });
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

describe('worker setting (HLS_WATERMARK_ENABLED, HLS_WATERMARK_OPACITY, HLS_WATERMARK_SCALE)', () => {
  const env = (e: Record<string, string>) => e as unknown as NodeJS.ProcessEnv;
  const DEFAULT = { opacity: 0.5, heightPerShortSide: 0.0423 };
  const ON = { HLS_WATERMARK_ENABLED: '1' };
  it('is OFF by default (owner 2026-12-06: the mark is a player overlay); only an explicit 1/true/yes/on turns it on', () => {
    expect(readWatermarkSetting(env({}))).toBeNull();
    expect(readEncoderSettings(env({}))).toEqual({ preset: 'slow', nice: 10, watermark: null });
    for (const off of ['', '0', 'false', 'no', 'off', 'banana']) expect(readWatermarkSetting(env({ HLS_WATERMARK_ENABLED: off }))).toBeNull();
    for (const on of ['1', 'true', 'TRUE ', 'yes', 'on']) expect(readWatermarkSetting(env({ HLS_WATERMARK_ENABLED: on }))).toEqual(DEFAULT);
    // the former switch (default on) is not read any more: it cannot turn burning back on by accident
    expect(readWatermarkSetting(env({ HLS_WATERMARK: 'on' }))).toBeNull();
    // the knobs alone do not turn it on
    expect(readWatermarkSetting(env({ HLS_WATERMARK_OPACITY: '0.35' }))).toBeNull();
    expect(readWatermarkSetting(env({ ...ON, HLS_WATERMARK_OPACITY: '0.35' }))).toEqual({ ...DEFAULT, opacity: 0.35 });
  });

  it('reads the size knob when enabled, clamped, with the default on garbage', () => {
    expect(readWatermarkSetting(env({ ...ON, HLS_WATERMARK_SCALE: '0.03' }))).toEqual({ ...DEFAULT, heightPerShortSide: 0.03 });
    expect(readWatermarkSetting(env({ ...ON, HLS_WATERMARK_SCALE: '3' }))).toEqual({ ...DEFAULT, heightPerShortSide: 0.067 });
    expect(readWatermarkSetting(env({ ...ON, HLS_WATERMARK_SCALE: 'duzy' }))).toEqual(DEFAULT);
  });
});
