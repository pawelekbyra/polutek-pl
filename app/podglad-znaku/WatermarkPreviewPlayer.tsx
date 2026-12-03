"use client";

import { useCallback, useEffect, useRef, useState } from "react";

type Level = { index: number; height: number };
type HlsInstance = {
  levels: Array<{ height: number }>;
  currentLevel: number;
  loadSource(url: string): void;
  attachMedia(media: HTMLMediaElement): void;
  destroy(): void;
  on(event: string, cb: () => void): void;
};

/**
 * Minimal comparison player for the watermark preview: native <video> controls (fullscreen, phone), hls.js light for
 * manual quality choice; Safari without MSE plays the master natively (quality then follows the network).
 */
export function WatermarkPreviewPlayer(props: { title: string; note: string; cleanUrl: string; watermarkedUrl: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const hlsRef = useRef<HlsInstance | null>(null);
  const [withMark, setWithMark] = useState(true);
  const [levels, setLevels] = useState<Level[]>([]);
  const [level, setLevel] = useState(-1);
  const [native, setNative] = useState(false);

  const load = useCallback(async (url: string, resumeAt: number, play: boolean, keepLevel: number) => {
    const video = videoRef.current;
    if (!video) return;
    hlsRef.current?.destroy();
    hlsRef.current = null;
    const { default: Hls } = await import("hls.js/light");
    const seek = () => {
      if (resumeAt > 0) video.currentTime = resumeAt;
      if (play) void video.play().catch(() => {});
    };
    if (!Hls.isSupported()) {
      setNative(true);
      video.src = url;
      video.addEventListener("loadedmetadata", seek, { once: true });
      return;
    }
    const hls = new Hls({ startLevel: keepLevel >= 0 ? keepLevel : -1 }) as unknown as HlsInstance;
    hlsRef.current = hls;
    hls.on(Hls.Events.MANIFEST_PARSED, () => {
      const list = hls.levels.map((l, index) => ({ index, height: l.height })).sort((a, b) => b.height - a.height);
      setLevels(list);
      if (keepLevel >= 0) hls.currentLevel = keepLevel;
      seek();
    });
    hls.loadSource(url);
    hls.attachMedia(video);
  }, []);

  useEffect(() => {
    void load(props.watermarkedUrl, 0, false, -1);
    return () => hlsRef.current?.destroy();
  }, [load, props.watermarkedUrl]);

  const toggle = (next: boolean) => {
    const video = videoRef.current;
    if (!video || next === withMark) return;
    setWithMark(next);
    void load(next ? props.watermarkedUrl : props.cleanUrl, video.currentTime, !video.paused, level);
  };

  const chooseLevel = (value: number) => {
    setLevel(value);
    if (hlsRef.current) hlsRef.current.currentLevel = value;
  };

  return (
    <section>
      <h2 className="text-lg font-semibold">
        {props.title} <span className="text-sm font-normal opacity-70">({props.note})</span>
      </h2>
      <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
        <button type="button" onClick={() => toggle(false)} className={`rounded-full border px-3 py-1 ${withMark ? "" : "bg-[var(--chan-blue,#2563eb)] text-white"}`}>
          bez znaku (dzisiaj)
        </button>
        <button type="button" onClick={() => toggle(true)} className={`rounded-full border px-3 py-1 ${withMark ? "bg-[var(--chan-blue,#2563eb)] text-white" : ""}`}>
          ze znakiem
        </button>
        {native ? (
          <span className="opacity-70">jakość: automatyczna (odtwarzacz systemowy)</span>
        ) : (
          <label className="flex items-center gap-1">
            jakość
            <select value={level} onChange={(e) => chooseLevel(Number(e.target.value))} className="rounded border px-2 py-1">
              <option value={-1}>auto</option>
              {levels.map((l) => (
                <option key={l.index} value={l.index}>
                  {l.height}p
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <video ref={videoRef} controls playsInline className="mt-3 aspect-video w-full bg-black" />
    </section>
  );
}
