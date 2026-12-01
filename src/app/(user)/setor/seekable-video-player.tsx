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

interface VideoChapter {
  step: number;
  title: string;
  startSec: number;
  durationSec: number;
}

const TUTORIAL_2FA_CHAPTERS: readonly VideoChapter[] = [
  { step: 1, title: "Persiapan Akun", startSec: 0, durationSec: 10 },
  { step: 2, title: "Menu Keamanan", startSec: 10, durationSec: 10 },
  { step: 3, title: "Verifikasi 2 Langkah", startSec: 20, durationSec: 12 },
  { step: 4, title: "Pilih Autentikator", startSec: 32, durationSec: 10 },
  { step: 5, title: "Salin Secret Key", startSec: 42, durationSec: 12 },
  { step: 6, title: "Tempel di Winter 2FA", startSec: 54, durationSec: 12 },
  { step: 7, title: "Verifikasi Kode OTP", startSec: 66, durationSec: 10 },
  { step: 8, title: "Cek Status Live", startSec: 76, durationSec: 8 },
  { step: 9, title: "Kirim Setoran", startSec: 84, durationSec: 7 },
];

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

  const jumpToSecond = (sec: number) => {
    const el = videoRef.current;
    setCurrentTime(sec);
    if (!el) return;
    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : 91;
    el.currentTime = Math.min(sec, maxDur);
    if (el.paused) {
      el.play().catch(() => {});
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

  const activeChapterStep = React.useMemo(() => {
    for (let i = TUTORIAL_2FA_CHAPTERS.length - 1; i >= 0; i--) {
      if (currentTime >= TUTORIAL_2FA_CHAPTERS[i].startSec) {
        return TUTORIAL_2FA_CHAPTERS[i].step;
      }
    }
    return 1;
  }, [currentTime]);

  return (
    <div className="space-y-3">
      <div
        ref={containerRef}
        className="group relative w-full rounded-2xl overflow-hidden bg-black border border-white/10 select-none"
      >
        <div className="relative w-full aspect-video bg-black cursor-pointer" onClick={togglePlay}>
          <video
            ref={videoRef}
            src={src}
            playsInline
            preload="auto"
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
            className="h-full w-full object-contain block"
          />

          {!isPlaying && (
            <div className="absolute inset-0 flex items-center justify-center bg-black/35 transition-opacity">
              <span className="flex size-14 sm:size-16 items-center justify-center rounded-full bg-sky-500/90 hover:bg-sky-400 text-white shadow-[0_0_35px_rgba(56,189,248,0.65)] ring-4 ring-white/20 transition-transform hover:scale-105">
                <Play className="size-7 fill-white ml-0.5" />
              </span>
            </div>
          )}
        </div>

        {/* Custom Interactive Timeline & Controls */}
        <div className="bg-[#0b0e17] border-t border-white/10 px-3 sm:px-4 py-2.5 space-y-1.5">
          <div className="relative flex items-center w-full">
            <SakugaSlider
              label="Geser atau klik untuk memilih detik video"
              min={0}
              max={duration > 0 ? Number(duration.toFixed(2)) : 90.92}
              step={0.1}
              value={Number(currentTime.toFixed(1))}
              unit=""
              hideValueBubble
              onValueInput={(val) => applySeekValue(val, true)}
              onValueChange={(val) => applySeekValue(val, false)}
              className="sk-slider-full"
            />
          </div>

          <div className="flex items-center justify-between gap-2 text-xs text-zinc-200">
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              <button
                type="button"
                onClick={togglePlay}
                className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white transition-colors cursor-pointer"
                title={isPlaying ? "Pause" : "Play"}
              >
                {isPlaying ? <Pause className="size-4" /> : <Play className="size-4 fill-white" />}
              </button>

              <button
                type="button"
                onClick={() => skipBy(-10)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] font-bold text-zinc-300 hover:text-white transition-colors cursor-pointer"
                title="Mundur 10 detik"
              >
                <RotateCcw className="size-3.5" />
                <span>10s</span>
              </button>

              <button
                type="button"
                onClick={() => skipBy(10)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white/5 hover:bg-white/15 text-[11px] font-bold text-zinc-300 hover:text-white transition-colors cursor-pointer"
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

      {/* Interactive Clickable Chapters with Start Time & Duration */}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-zinc-400 px-0.5">
          <span className="font-semibold text-zinc-300">
            Langkah Cepat Video (Klik untuk lompat detik):
          </span>
          <span className="font-mono text-[10px]">9 langkah • total ~1:31</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
          {TUTORIAL_2FA_CHAPTERS.map((ch) => {
            const isActive = activeChapterStep === ch.step;
            return (
              <button
                key={ch.step}
                type="button"
                onClick={() => jumpToSecond(ch.startSec)}
                className={`flex items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] transition-all cursor-pointer ${
                  isActive
                    ? "border-sky-400/60 bg-sky-500/20 text-white shadow-xs"
                    : "border-white/10 bg-black/40 text-zinc-300 hover:bg-white/5 hover:border-white/20"
                }`}
              >
                <span className="min-w-0 flex items-center gap-1.5 truncate">
                  <span
                    className={`inline-flex size-4 shrink-0 items-center justify-center rounded-full text-[9px] font-extrabold ${
                      isActive
                        ? "bg-sky-400 text-zinc-950"
                        : "bg-white/10 text-zinc-400"
                    }`}
                  >
                    {ch.step}
                  </span>
                  <span className="font-semibold truncate">{ch.title}</span>
                </span>
                <span className="shrink-0 font-mono text-[10px] text-sky-300/90">
                  {formatTime(ch.startSec)}{" "}
                  <span className="text-zinc-500">({ch.durationSec}d)</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
