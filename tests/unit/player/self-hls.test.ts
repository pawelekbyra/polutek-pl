import { describe, expect, it, vi } from 'vitest';
import Hls from 'hls.js';
import {
  HLS_AUTH_RETRIES,
  TOKEN_RENEW_BEFORE_MS,
  TOKEN_RENEW_MIN_GAP_MS,
  TOKEN_RENEW_WAIT_MS,
  buildSelfHlsConfig,
  createTokenFreshener,
  connectionStartEstimate,
  startBandwidthEstimate,
  HLS_SEGMENT_SECONDS,
  START_SEGMENT_BUDGET_SECONDS,
  START_ESTIMATE_FLOOR,
  streamIdentity,
  withCurrentToken,
} from '@/app/components/player/self-hls';

const ORIGIN = 'https://video.pawelperfect.com';
const VIDEO = 'c52f0407-b0e8-4b5c-b6d3-a9f152653002';
const OLD = `${ORIGIN}/h/1800000000.${'a'.repeat(43)}/${VIDEO}/v1/master.m3u8`;
const NEW = `${ORIGIN}/h/1800021600.${'b'.repeat(43)}/${VIDEO}/v1/master.m3u8`;
const ATTEMPT = '9a4186c7-ef23-4a16-a3e0-8db8e89302d1';
const OLD_ATTEMPT = `${ORIGIN}/h/1800000000.${'a'.repeat(43)}/${VIDEO}/v1~${ATTEMPT}/master.m3u8`;
const NEW_ATTEMPT = `${ORIGIN}/h/1800021600.${'b'.repeat(43)}/${VIDEO}/v1~${ATTEMPT}/master.m3u8`;

describe('own HLS player helpers', () => {
  it('identifies a stream without its token', () => {
    expect(streamIdentity(OLD)).toBe(`${ORIGIN}/${VIDEO}/v1`);
    expect(streamIdentity(OLD)).toBe(streamIdentity(NEW));
    expect(streamIdentity(NEW.replace('/v1/', '/v2/'))).not.toBe(streamIdentity(OLD));
    expect(streamIdentity(undefined)).toBeNull();
  });

  it('rewrites every request of the same stream to the newest token, and nothing else', () => {
    const seg = OLD.replace('master.m3u8', '720p/seg_00003.m4s');
    expect(withCurrentToken(seg, NEW)).toBe(NEW.replace('master.m3u8', '720p/seg_00003.m4s'));
    // another version, another video, another host: untouched
    expect(withCurrentToken(seg, NEW.replace('/v1/', '/v2/'))).toBe(seg);
    expect(withCurrentToken(seg, NEW.replace(VIDEO, 'other-video-id-1234'))).toBe(seg);
    expect(withCurrentToken(seg, NEW.replace(ORIGIN, 'https://evil.example'))).toBe(seg);
    expect(withCurrentToken('https://subs.example/pl.vtt', NEW)).toBe('https://subs.example/pl.vtt');
    expect(withCurrentToken(seg, null)).toBe(seg);
  });

  it('keeps attempt identity stable when refreshing an attempt-scoped asset token', () => {
    const segment = OLD_ATTEMPT.replace('master.m3u8', '720p/seg_00003.m4s');
    expect(streamIdentity(OLD_ATTEMPT)).toBe(`${ORIGIN}/${VIDEO}/v1~${ATTEMPT}`);
    expect(streamIdentity(OLD_ATTEMPT)).toBe(streamIdentity(NEW_ATTEMPT));
    expect(withCurrentToken(segment, NEW_ATTEMPT)).toBe(NEW_ATTEMPT.replace('master.m3u8', '720p/seg_00003.m4s'));
    expect(withCurrentToken(segment, NEW_ATTEMPT.replace(ATTEMPT, 'bc23f3d9-673a-4510-89e7-cb09eaa44992'))).toBe(segment);
  });

  it('starts from the browser bandwidth estimate when there is one', () => {
    expect(connectionStartEstimate(undefined)).toBeUndefined();
    expect(connectionStartEstimate({ downlink: 5 })).toBe(4_000_000);
    expect(connectionStartEstimate({ downlink: 50 })).toBe(8_000_000);
    expect(connectionStartEstimate({ saveData: true, downlink: 10 })).toBe(250_000);
    expect(connectionStartEstimate({ effectiveType: '2g' })).toBe(250_000);
    expect(connectionStartEstimate({ downlink: 0 })).toBeUndefined();
  });

  it('scales the start estimate so the first 6 s segment loads in ~1.5 s, never below the lowest rung', () => {
    expect(HLS_SEGMENT_SECONDS).toBe(6);
    expect(START_SEGMENT_BUDGET_SECONDS).toBe(1.5);
    expect(startBandwidthEstimate(undefined)).toBeUndefined();
    // Chrome's usual estimate (10 Mb/s cap x 0.8): 2 Mb/s, so the 360p rung (~1.3 Mb/s peak), not 720p60 (~5 Mb/s).
    expect(startBandwidthEstimate(8_000_000)).toBe(2_000_000);
    expect(startBandwidthEstimate(4_000_000)).toBe(1_000_000);
    // A slow link lands on the lowest rung (~0.5 Mb/s peak) instead of hls.js's fallback to the first variant.
    expect(startBandwidthEstimate(800_000)).toBe(START_ESTIMATE_FLOOR);
    expect(startBandwidthEstimate(250_000)).toBe(START_ESTIMATE_FLOOR);
  });

  it('picks 360p, not 720p60, as the first rung of the production ladder on a 10 Mb/s Chrome estimate', () => {
    // hls.js's first pick (abr-controller findBestLevel): the highest rung whose PEAK bitrate fits the estimate.
    const ladder = [
      { name: '234p', peak: 504_888 },
      { name: '360p', peak: 1_312_014 },
      { name: '540p', peak: 3_470_660 },
      { name: '720p', peak: 5_079_099 },
    ];
    const pick = (bw: number) => [...ladder].reverse().find((rung) => rung.peak <= bw)?.name ?? 'first variant';
    expect(pick(connectionStartEstimate({ downlink: 10 })!)).toBe('720p'); // before: a 3.5 MB first segment
    expect(pick(startBandwidthEstimate(connectionStartEstimate({ downlink: 10 }))!)).toBe('360p');
    expect(pick(startBandwidthEstimate(connectionStartEstimate({ downlink: 5 }))!)).toBe('234p');
    expect(pick(startBandwidthEstimate(connectionStartEstimate({ saveData: true }))!)).toBe('234p');
  });

  const config = (over: Partial<Parameters<typeof buildSelfHlsConfig>[0]> = {}) => {
    const onAuthError = vi.fn();
    const ensureFreshToken = vi.fn(async () => undefined);
    const cfg = buildSelfHlsConfig({
      defaults: Hls.DefaultConfig,
      currentMasterUrl: () => NEW,
      ensureFreshToken,
      onAuthError,
      ...over,
    });
    return { cfg, onAuthError, ensureFreshToken };
  };

  it('does no bandwidth test download; starts at the first variant without an estimate', () => {
    const { cfg } = config();
    expect(cfg.testBandwidth).toBe(false);
    expect(cfg.startLevel).toBeUndefined(); // hls.js then starts with the master's first variant
    expect(cfg.startFragPrefetch).toBe(true);
    const withEstimate = config({ connection: { downlink: 2 } }).cfg;
    expect(withEstimate).toMatchObject({ startLevel: -1, abrEwmaDefaultEstimate: START_ESTIMATE_FLOOR });
    const fastLink = config({ connection: { downlink: 10 } }).cfg;
    expect(fastLink).toMatchObject({ startLevel: -1, abrEwmaDefaultEstimate: 2_000_000 });
  });

  it('opens each request with the newest token, after making sure the token is fresh', async () => {
    const { cfg, ensureFreshToken } = config();
    const xhr = { open: vi.fn() } as unknown as XMLHttpRequest;
    await cfg.xhrSetup!(xhr, OLD.replace('master.m3u8', '540p/index.m3u8'), {} as never);
    expect(ensureFreshToken).toHaveBeenCalled();
    expect(xhr.open).toHaveBeenCalledWith('GET', NEW.replace('master.m3u8', '540p/index.m3u8'), true);
  });

  it('renews and retries a request the edge refused (403), a few times only', () => {
    const { cfg, onAuthError } = config();
    const retry = cfg.fragLoadPolicy!.default.errorRetry!.shouldRetry!;
    const policy = cfg.fragLoadPolicy!.default.errorRetry!;
    expect(retry(policy, 0, false, { code: 403, text: '' } as never, false)).toBe(true);
    expect(onAuthError).toHaveBeenCalledTimes(1);
    expect(retry(policy, HLS_AUTH_RETRIES, false, { code: 403, text: '' } as never, false)).toBe(false);
    // other errors keep hls.js's own decision and limit
    const normalMax = Hls.DefaultConfig.fragLoadPolicy.default.errorRetry!.maxNumRetry;
    expect(retry(policy, 0, false, { code: 500, text: '' } as never, true)).toBe(true);
    expect(retry(policy, normalMax, false, { code: 500, text: '' } as never, true)).toBe(false);
    expect(retry(policy, 0, false, { code: 404, text: '' } as never, false)).toBe(false);
    // the manifest and playlists are covered too
    expect(cfg.manifestLoadPolicy!.default.errorRetry!.shouldRetry).toBeTypeOf('function');
    expect(cfg.playlistLoadPolicy!.default.errorRetry!.shouldRetry).toBeTypeOf('function');
  });
});

describe('createTokenFreshener (hls.js requests after a pause or a slept tab)', () => {
  it('does nothing while the token has more than the renew window left', async () => {
    let now = 1_000_000;
    const renew = vi.fn(async () => null);
    const ensure = createTokenFreshener({ expiresAt: () => now + 4 * 60_000, renew, now: () => now });
    await ensure();
    expect(renew).not.toHaveBeenCalled();
    expect(createTokenFreshener({ expiresAt: () => null, renew, now: () => now })).toBeTypeOf('function');
    await createTokenFreshener({ expiresAt: () => null, renew, now: () => now })();
    expect(renew).not.toHaveBeenCalled();
  });

  it('waits for the renewal when the token is expiring or expired (resume after a long pause)', async () => {
    const now = 1_000_000;
    let release!: () => void;
    const renew = vi.fn(() => new Promise<void>((resolve) => { release = resolve; }));
    const ensure = createTokenFreshener({ expiresAt: () => now - 60_000, renew, now: () => now });
    let done = false;
    const run = ensure().then(() => { done = true; });
    await Promise.resolve();
    expect(renew).toHaveBeenCalledTimes(1);
    expect(done).toBe(false);
    release();
    await run;
    expect(done).toBe(true);
  });

  it('gives up waiting after TOKEN_RENEW_WAIT_MS and lets the request go out', async () => {
    vi.useFakeTimers();
    try {
      const renew = vi.fn(() => new Promise<void>(() => undefined));
      const ensure = createTokenFreshener({ expiresAt: () => Date.now() + TOKEN_RENEW_BEFORE_MS - 1, renew });
      let done = false;
      void ensure().then(() => { done = true; });
      await vi.advanceTimersByTimeAsync(TOKEN_RENEW_WAIT_MS - 1);
      expect(done).toBe(false);
      await vi.advanceTimersByTimeAsync(2);
      expect(done).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('concurrent requests share one renewal; a failed renewal is not restarted by every segment', async () => {
    let now = 1_000_000;
    const renew = vi.fn(async () => { throw new Error('network'); });
    const ensure = createTokenFreshener({ expiresAt: () => now - 1, renew, now: () => now });
    await Promise.all([ensure(), ensure(), ensure()]);
    expect(renew).toHaveBeenCalledTimes(1);
    now += TOKEN_RENEW_MIN_GAP_MS - 1;
    await ensure();
    expect(renew).toHaveBeenCalledTimes(1);
    now += 2;
    await ensure();
    expect(renew).toHaveBeenCalledTimes(2);
  });
});
