"use client";

import * as React from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  RotateCcw,
  RotateCw,
} from "lucide-react";
import { SakugaSlider } from "@/components/ui/sakuga-controls";

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

export function SeekableVideoPlayer({
  src,
  autoPlayOnMount = false,
}: {
  src: string;
  autoPlayOnMount?: boolean;
}) {
  const videoRef = React.useRef<HTMLVideoElement>(null);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [isPlaying, setIsPlaying] = React.useState(false);
  const [isMuted, setIsMuted] = React.useState(false);
  const [currentTime, setCurrentTime] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [isScrubbing, setIsScrubbing] = React.useState(false);

  React.useEffect(() => {
    if (!autoPlayOnMount) return;
    const el = videoRef.current;
    if (!el) return;
    el.play().catch(() => {});
  }, [autoPlayOnMount]);

  const togglePlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const toggleMute = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    setIsMuted(el.muted);
  };

  const skipBy = (delta: number) => {
    const el = videoRef.current;
    if (!el) return;
    const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const next = Math.max(0, Math.min(dur || 9999, el.currentTime + delta));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const applySeekValue = (val: number, scrubbing: boolean) => {
    setIsScrubbing(scrubbing);
    setCurrentTime(val);
    if (videoRef.current && Number.isFinite(val)) {
      videoRef.current.currentTime = val;
    }
  };

  const handleFullscreen = () => {
    const el = containerRef.current;
    const vid = videoRef.current as any;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (el?.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    } else if (vid?.webkitEnterFullscreen) {
      vid.webkitEnterFullscreen();
    }
  };

  return (
    <div
      ref={containerRef}
      className="group relative w-full rounded-2xl overflow-hidden bg-black border border-white/10 select-none"
    >
      <div className="relative aspect-video w-full cursor-pointer" onClick={togglePlay}>
        <video
          ref={videoRef}
          src={src}
          playsInline
          preload="metadata"
          onLoadedMetadata={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) {
              setDuration(e.currentTarget.duration);
            }
          }}
          onDurationChange={(e) => {
            if (Number.isFinite(e.currentTarget.duration)) {
              setDuration(e.currentTarget.duration);
            }
          }}
          onTimeUpdate={(e) => {
            if (!isScrubbing) {
              setCurrentTime(e.currentTarget.currentTime);
            }
          }}
          onPlay={() => setIsPlaying(true)}
          onPause={() => setIsPlaying(false)}
          onEnded={() => setIsPlaying(false)}
          onVolumeChange={(e) => setIsMuted(e.currentTarget.muted)}
          className="h-full w-full object-contain bg-black block"
        />

        {/* Center Play overlay when paused */}
        {!isPlaying && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30 transition-opacity">
            <span className="flex size-14 sm:size-16 items-center justify-center rounded-full bg-sky-500/90 text-white shadow-[0_0_30px_rgba(56,189,248,0.6)] ring-4 ring-white/20 transition-transform group-hover:scale-105">
              <Play className="size-6 sm:size-7 fill-white ml-0.5" />
            </span>
          </div>
        )}
      </div>

      {/* Custom Always-Seekable Control Bar */}
      <div className="bg-[#0b0e17] border-t border-white/10 px-3 sm:px-4 py-2.5 space-y-2">
        <SakugaSlider
          label="Geser durasi video tutorial"
          min={0}
          max={duration > 0 ? Number(duration.toFixed(2)) : 91}
          step={0.1}
          value={Number(currentTime.toFixed(1))}
          unit=""
          hideValueBubble
          onValueInput={(val) => applySeekValue(val, true)}
          onValueChange={(val) => applySeekValue(val, false)}
          className="sk-slider-full"
        />

        {/* Buttons Row */}
        <div className="flex items-center justify-between gap-2 text-xs text-zinc-200">
          <div className="flex items-center gap-1.5 sm:gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white transition-colors cursor-pointer"
              title={isPlaying ? "Jeda" : "Putar"}
            >
              {isPlaying ? <Pause className="size-4" /> : <Play className="size-4 fill-white" />}
            </button>

            <button
              type="button"
              onClick={() => skipBy(-10)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] font-semibold text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title="Mundur 10 detik"
            >
              <RotateCcw className="size-3.5" />
              <span>10s</span>
            </button>

            <button
              type="button"
              onClick={() => skipBy(10)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] font-semibold text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title="Maju 10 detik"
            >
              <span>10s</span>
              <RotateCw className="size-3.5" />
            </button>

            <span className="font-mono text-[11px] sm:text-xs text-zinc-300 tabular-nums ml-1">
              <strong className="text-white">{formatTime(currentTime)}</strong>
              <span className="text-zinc-500"> / {formatTime(duration || 90.92)}</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={toggleMute}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title={isMuted ? "Nyalakan suara" : "Bisukan suara"}
            >
              {isMuted ? <VolumeX className="size-4 text-rose-400" /> : <Volume2 className="size-4" />}
            </button>
            <button
              type="button"
              onClick={handleFullscreen}
              className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white transition-colors cursor-pointer"
              title="Layar penuh"
            >
              <Maximize className="size-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
