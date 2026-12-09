import { describe, expect, it } from 'vitest';
import { buildFirstFrameArgs, buildPosterArgs, planLadder } from '@/scripts/hls/encode-hls.mjs';
import { buildFirstFrameFromSegmentArgs, firstFrameSources, pickTopVariant, resolveRelative } from '@/scripts/hls/first-frame.mjs';

// The player's first-frame cover (docs/operations/VIDEO-PIPELINE.md §11). Real ffmpeg: encode-hls.ffmpeg.test.ts.

describe('buildFirstFrameArgs (new encodes: from the clean source)', () => {
  const top = planLadder(1920, 1080)[0];
  const base = { input: 'in.mp4', top, interlaced: false, color: { transfer: 'bt709' } };
  const args = buildFirstFrameArgs({ ...base, outFile: 'o/first-frame.jpg' }) as string[];
  const poster = buildPosterArgs({ ...base, seconds: 3, outFile: 'o/poster.jpg' }) as string[];

  it('takes the first decoded frame: no seek at all', () => {
    expect(args).not.toContain('-ss');
    expect(args.filter((x) => x === '-i')).toHaveLength(1);
    expect(args.slice(args.indexOf('-frames:v'), args.indexOf('-frames:v') + 2)).toEqual(['-frames:v', '1']);
  });

  it('is framed exactly like the poster and the top rung (same filter chain, capped at 1280 px), in better quality', () => {
    expect(args[args.indexOf('-vf') + 1]).toBe(poster[poster.indexOf('-vf') + 1]);
    expect(args.slice(-3)).toEqual(['-q:v', '2', 'o/first-frame.jpg']);
    expect(args.join(' ')).not.toMatch(/overlay|watermark|\.png/);
  });

  it('de-interlaces and tone-maps like the ladder', () => {
    const vf = (buildFirstFrameArgs({ ...base, interlaced: true, color: { transfer: 'arib-std-b67', primaries: 'bt2020', matrix: 'bt2020nc' }, outFile: 'x.jpg' }) as string[]);
    const chain = vf[vf.indexOf('-vf') + 1];
    expect(chain.startsWith('bwdif=mode=send_frame,zscale=')).toBe(true);
  });
});

describe('first frame from an existing output (backfill)', () => {
  const MASTER = [
    '#EXTM3U',
    '#EXT-X-STREAM-INF:BANDWIDTH=900000,AVERAGE-BANDWIDTH=700000,RESOLUTION=640x360,FRAME-RATE=30.000,CODECS="avc1.64001e"',
    '360p/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=6000000,RESOLUTION=1920x1080,FRAME-RATE=30.000,CODECS="avc1.640028"',
    '1080p/index.m3u8',
    '#EXT-X-STREAM-INF:BANDWIDTH=3000000,RESOLUTION=1280x720,FRAME-RATE=60.000,CODECS="avc1.640020"',
    '720p/index.m3u8',
  ].join('\n');
  const INDEX = ['#EXTM3U', '#EXT-X-PLAYLIST-TYPE:VOD', '#EXT-X-MAP:URI="init.mp4"', '#EXTINF:6.000,', 'seg_00001.m4s', '#EXTINF:6.000,', 'seg_00002.m4s', '#EXT-X-ENDLIST'].join('\n');

  it('picks the top rendition (most pixels, then bandwidth)', () => {
    expect(pickTopVariant(MASTER)).toBe('1080p/index.m3u8');
    expect(pickTopVariant('#EXTM3U\n')).toBeNull();
    const tie = '#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=1,RESOLUTION=640x360\na/index.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=2,RESOLUTION=640x360\nb/index.m3u8\n';
    expect(pickTopVariant(tie)).toBe('b/index.m3u8');
    // AVERAGE-BANDWIDTH is not BANDWIDTH
    expect(pickTopVariant('#EXT-X-STREAM-INF:AVERAGE-BANDWIDTH=9,BANDWIDTH=1\na.m3u8\n#EXT-X-STREAM-INF:BANDWIDTH=5\nb.m3u8')).toBe('b.m3u8');
  });

  it('finds the init segment and the first media segment of that rendition', async () => {
    const asked: string[] = [];
    const src = await firstFrameSources(MASTER, (rel: string) => {
      asked.push(rel);
      return INDEX;
    });
    expect(asked).toEqual(['1080p/index.m3u8']);
    expect(src).toEqual({ variant: '1080p/index.m3u8', init: '1080p/init.mp4', segment: '1080p/seg_00001.m4s' });
  });

  it('refuses playlists it cannot use', async () => {
    await expect(firstFrameSources('#EXTM3U', () => INDEX)).rejects.toThrow(/no variants/);
    await expect(firstFrameSources(MASTER, () => '#EXTM3U\n#EXTINF:6,\nseg.m4s')).rejects.toThrow(/init/);
    await expect(firstFrameSources(MASTER, () => '#EXTM3U\n#EXT-X-MAP:URI="init.mp4"')).rejects.toThrow(/no segments/);
  });

  it('never leaves the output folder', () => {
    expect(resolveRelative('720p/index.m3u8', 'seg.m4s')).toBe('720p/seg.m4s');
    expect(resolveRelative('index.m3u8', 'seg.m4s')).toBe('seg.m4s');
    for (const bad of ['../x.m4s', '/abs.m4s', 'https://evil/x.m4s']) expect(() => resolveRelative('720p/index.m3u8', bad)).toThrow();
  });

  it('decodes one video frame, capped at 1280 px like the encoder cover', () => {
    const args = buildFirstFrameFromSegmentArgs({ input: 'j.mp4', outFile: 'o.jpg' }) as string[];
    expect(args).toContain('-frames:v');
    expect(args.join(' ')).toContain("scale='min(1280,iw)':'min(1280,ih)'");
    expect(args.slice(-3)).toEqual(['-q:v', '2', 'o.jpg']);
  });
});
