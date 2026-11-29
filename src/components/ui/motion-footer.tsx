"use client";

import { parseCmsVideo } from "@/lib/cms-video";
import * as React from "react";
import { useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import { cn } from "@/lib/utils";
import { type SiteConfig, DEFAULT_SITE_CONFIG } from "@/lib/supabase";
import {
  LogIn,
  UserPlus,
  Banknote,
  ShieldCheck,
  Users,
  Clock,
  Wrench,
  ArrowRight,
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
} from "lucide-react";
import { SakugaSlider } from "@/components/ui/sakuga-controls";

function formatShowcaseTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

// Register ScrollTrigger safely for React
if (typeof window !== "undefined") {
  gsap.registerPlugin(ScrollTrigger);
}

const STYLES = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800;900&display=swap');

.cinematic-footer-wrapper {
  font-family: 'Plus Jakarta Sans', var(--font-sans), sans-serif;
  -webkit-font-smoothing: antialiased;
  
  --foreground: #f8fafc;
  --background: #07080d;
  --primary: #38bdf8;
  --secondary: #818cf8;
  --destructive: #ef4444;
  --muted-foreground: #a1a1aa;
  --border: rgba(255, 255, 255, 0.1);

  --pill-bg-1: rgba(255, 255, 255, 0.06);
  --pill-bg-2: rgba(255, 255, 255, 0.02);
  --pill-shadow: rgba(0, 0, 0, 0.65);
  --pill-highlight: rgba(255, 255, 255, 0.16);
  --pill-inset-shadow: rgba(0, 0, 0, 0.6);
  --pill-border: rgba(255, 255, 255, 0.1);
  
  --pill-bg-1-hover: rgba(255, 255, 255, 0.11);
  --pill-bg-2-hover: rgba(255, 255, 255, 0.04);
  --pill-border-hover: rgba(56, 189, 248, 0.4);
  --pill-shadow-hover: rgba(0, 0, 0, 0.85);
  --pill-highlight-hover: rgba(255, 255, 255, 0.28);
}

@keyframes footer-breathe {
  0% { transform: translate(-50%, -50%) scale(0.98); opacity: 0.55; }
  100% { transform: translate(-50%, -50%) scale(1.12); opacity: 0.95; }
}

@keyframes footer-scroll-marquee {
  from { transform: translateX(0); }
  to { transform: translateX(-50%); }
}

@keyframes float-subtle-1 {
  0%, 100% { transform: translateY(0px) rotate(0deg); }
  50% { transform: translateY(-7px) rotate(0.7deg); }
}

@keyframes float-subtle-2 {
  0%, 100% { transform: translateY(0px) rotate(0deg); }
  50% { transform: translateY(7px) rotate(-0.7deg); }
}

.animate-footer-breathe {
  animation: footer-breathe 8s ease-in-out infinite alternate;
}

.animate-footer-scroll-marquee {
  animation: footer-scroll-marquee 30s linear infinite;
  display: flex;
  width: max-content;
  will-change: transform;
}

.animate-float-1 {
  animation: float-subtle-1 5s ease-in-out infinite;
}

.animate-float-2 {
  animation: float-subtle-2 6s ease-in-out infinite;
}

.footer-bg-grid {
  background-size: 52px 52px;
  background-image: 
    linear-gradient(to right, rgba(255, 255, 255, 0.038) 1px, transparent 1px),
    linear-gradient(to bottom, rgba(255, 255, 255, 0.038) 1px, transparent 1px);
  mask-image: linear-gradient(to bottom, transparent, black 12%, black 88%, transparent);
  -webkit-mask-image: linear-gradient(to bottom, transparent, black 12%, black 88%, transparent);
}

.footer-aurora {
  background: radial-gradient(
    circle at 50% 50%, 
    rgba(56, 189, 248, 0.18) 0%, 
    rgba(99, 102, 241, 0.12) 42%, 
    transparent 72%
  );
}

.footer-glass-pill {
  background: linear-gradient(145deg, var(--pill-bg-1) 0%, var(--pill-bg-2) 100%);
  box-shadow: 
      0 12px 30px -10px var(--pill-shadow), 
      inset 0 1px 1px var(--pill-highlight), 
      inset 0 -1px 2px var(--pill-inset-shadow);
  border: 1px solid var(--pill-border);
  backdrop-filter: blur(18px);
  -webkit-backdrop-filter: blur(18px);
  transition: all 0.35s cubic-bezier(0.16, 1, 0.3, 1);
  color: var(--foreground);
}

.footer-glass-pill:hover {
  background: linear-gradient(145deg, var(--pill-bg-1-hover) 0%, var(--pill-bg-2-hover) 100%);
  border-color: var(--pill-border-hover);
  box-shadow: 
      0 20px 40px -10px var(--pill-shadow-hover), 
      inset 0 1px 1px var(--pill-highlight-hover);
  color: #ffffff;
}

.footer-primary-cta {
  background: linear-gradient(135deg, #38bdf8 0%, #0ea5e9 45%, #2563eb 100%);
  box-shadow:
    0 14px 34px -6px rgba(14, 165, 233, 0.55),
    inset 0 1px 1px rgba(255, 255, 255, 0.4);
  border: 1px solid rgba(125, 211, 252, 0.45);
  transition: all 0.35s cubic-bezier(0.16, 1, 0.3, 1);
  color: #ffffff;
}

.footer-primary-cta:hover {
  box-shadow:
    0 20px 44px -6px rgba(56, 189, 248, 0.72),
    inset 0 1px 1px rgba(255, 255, 255, 0.6);
  filter: brightness(1.06);
}

.footer-giant-bg-text {
  font-size: clamp(3.1rem, 15vw, 13rem);
  line-height: 0.75;
  font-weight: 900;
  letter-spacing: -0.04em;
  color: transparent;
  -webkit-text-stroke: 1.5px rgba(255, 255, 255, 0.075);
  background: linear-gradient(180deg, rgba(255, 255, 255, 0.11) 0%, transparent 65%);
  -webkit-background-clip: text;
  background-clip: text;
  pointer-events: none;
  user-select: none;
}

.footer-text-glow {
  background: linear-gradient(180deg, #ffffff 15%, rgba(226, 232, 240, 0.6) 100%);
  -webkit-background-clip: text;
  -webkit-text-fill-color: transparent;
  background-clip: text;
  filter: drop-shadow(0px 0px 24px rgba(255, 255, 255, 0.18));
}

.floating-showcase-card {
  background: linear-gradient(180deg, rgba(22, 24, 33, 0.9) 0%, rgba(13, 14, 20, 0.94) 100%);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  border: 1px solid rgba(255, 255, 255, 0.11);
  box-shadow:
    0 24px 52px -12px rgba(0, 0, 0, 0.78),
    inset 0 1px 0 rgba(255, 255, 255, 0.12);
  transition: all 0.35s ease;
}

.floating-showcase-card:hover {
  border-color: rgba(56, 189, 248, 0.35);
  box-shadow:
    0 28px 56px -12px rgba(56, 189, 248, 0.2),
    inset 0 1px 0 rgba(255, 255, 255, 0.18);
}
`;

export type MagneticButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> &
  React.AnchorHTMLAttributes<HTMLAnchorElement> & {
    as?: React.ElementType;
  };

export const MagneticButton = React.forwardRef<HTMLElement, MagneticButtonProps>(
  ({ className, children, as: Component = "button", ...props }, forwardedRef) => {
    const localRef = useRef<HTMLElement>(null);

    useEffect(() => {
      if (typeof window !== "undefined") {
        const element = localRef.current;
        if (!element) return;

        const ctx = gsap.context(() => {
          const handleMouseMove = (e: MouseEvent) => {
            const rect = element.getBoundingClientRect();
            const h = rect.width / 2;
            const w = rect.height / 2;
            const x = e.clientX - rect.left - h;
            const y = e.clientY - rect.top - w;

            gsap.to(element, {
              x: x * 0.28,
              y: y * 0.28,
              rotationX: -y * 0.1,
              rotationY: x * 0.1,
              scale: 1.03,
              ease: "power2.out",
              duration: 0.35,
            });
          };

          const handleMouseLeave = () => {
            gsap.to(element, {
              x: 0,
              y: 0,
              rotationX: 0,
              rotationY: 0,
              scale: 1,
              ease: "elastic.out(1, 0.35)",
              duration: 1,
            });
          };

          element.addEventListener("mousemove", handleMouseMove as any);
          element.addEventListener("mouseleave", handleMouseLeave);

          return () => {
            element.removeEventListener("mousemove", handleMouseMove as any);
            element.removeEventListener("mouseleave", handleMouseLeave);
          };
        }, element);

        return () => ctx.revert();
      }
    }, []);

    return (
      <Component
        ref={(node: HTMLElement) => {
          (localRef as any).current = node;
          if (typeof forwardedRef === "function") forwardedRef(node);
          else if (forwardedRef) (forwardedRef as any).current = node;
        }}
        className={cn("cursor-pointer", className)}
        {...props}
      >
        {children}
      </Component>
    );
  }
);
MagneticButton.displayName = "MagneticButton";

export const MarqueeItem = ({ text }: { text?: string }) => {
  if (text) {
    const parts = text.split("•").map((s) => s.trim()).filter(Boolean);
    return (
      <div className="flex items-center space-x-10 px-6">
        {parts.map((part, i) => (
          <React.Fragment key={i}>
            <span>{part}</span>
            <span className="text-sky-400 font-bold">✦</span>
          </React.Fragment>
        ))}
      </div>
    );
  }
  return (
    <div className="flex items-center space-x-10 px-6">
      <span>Pencairan Instan</span> <span className="text-sky-400 font-bold">✦</span>
      <span>Admin Support 24/7</span> <span className="text-sky-400 font-bold">✦</span>
      <span>Verifikasi Cepat</span> <span className="text-sky-400 font-bold">✦</span>
      <span>Pencairan Instan</span> <span className="text-sky-400 font-bold">✦</span>
      <span>Admin Support 24/7</span> <span className="text-sky-400 font-bold">✦</span>
      <span>Verifikasi Cepat</span> <span className="text-sky-400 font-bold">✦</span>
    </div>
  );
};

const LIVE_FEED_ITEMS = [
  { amount: "Rp 90.000 Cair", detail: "DANA · 2 menit lalu" },
  { amount: "Rp 45.000 Cair", detail: "DANA · Baru saja" },
  { amount: "Rp 135.000 Cair", detail: "DANA · 4 menit lalu" },
  { amount: "Rp 67.500 Cair", detail: "DANA · 1 menit lalu" },
];

function DanaLogoInline() {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-[#118EEA]/15 border border-[#118EEA]/45 px-2.5 py-0.5 align-middle shadow-[0_0_16px_rgba(17,142,234,0.28)]"
      aria-label="DANA"
    >
      <svg
        className="h-3.5 w-auto shrink-0"
        viewBox="0 0 28 20"
        fill="none"
        aria-hidden="true"
      >
        <path
          d="M2.5 5.2C6.8 2.6 12.2 2.6 16.5 5.2C19.8 7.2 23.1 7.2 25.5 5.7V11.3C23.1 12.8 19.8 12.8 16.5 10.8C12.2 8.2 6.8 8.2 2.5 10.8V5.2Z"
          fill="#118EEA"
        />
        <path
          d="M2.5 11.4C6.8 8.8 12.2 8.8 16.5 11.4C19.8 13.4 23.1 13.4 25.5 11.9V15.4C23.1 16.9 19.8 16.9 16.5 14.9C12.2 12.3 6.8 12.3 2.5 14.9V11.4Z"
          fill="#38BDF8"
        />
      </svg>
      <span className="text-xs sm:text-sm font-black tracking-wide text-[#38bdf8]">
        DANA
      </span>
    </span>
  );
}

export interface CinematicFooterProps {
  singlePage?: boolean;
  directReveal?: boolean;
  giantText?: string;
  onPill1Click?: () => void;
  onPill2Click?: () => void;
  onTutorialClick?: () => void;
  craftedByText?: string;
  onOpenRegister?: () => void;
  onOpenLogin?: () => void;
  siteConfig?: SiteConfig;
}

export function CinematicFooter({
  singlePage = false,
  directReveal = false,
  giantText = "SETOR GMAIL",
  onPill1Click,
  onPill2Click,
  onTutorialClick: _onTutorialClick,
  craftedByText = "Winter",
  onOpenRegister,
  onOpenLogin,
  siteConfig,
}: CinematicFooterProps = {}) {
  const cfg = siteConfig || DEFAULT_SITE_CONFIG;
  const isOnePage = singlePage || directReveal;
  const wrapperRef = useRef<HTMLDivElement>(null);
  const giantTextRef = useRef<HTMLDivElement>(null);
  const heroLeftRef = useRef<HTMLDivElement>(null);
  const heroRightRef = useRef<HTMLDivElement>(null);

  const [feedIdx, setFeedIdx] = React.useState<number>(0);
  const videoBoxRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isVideoMuted, setIsVideoMuted] = React.useState<boolean>(false);
  const [isVideoPlaying, setIsVideoPlaying] = React.useState<boolean>(true);
  const [videoCurrentTime, setVideoCurrentTime] = React.useState<number>(0);
  const [videoDuration, setVideoDuration] = React.useState<number>(0);
  const [isVideoScrubbing, setIsVideoScrubbing] = React.useState<boolean>(false);

  const toggleLandingVideoPlay = () => {
    const el = videoRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  };

  const toggleLandingVideoMute = () => {
    const el = videoRef.current;
    if (!el) return;
    el.muted = !el.muted;
    if (!el.muted && el.volume === 0) {
      el.volume = 1;
    }
    setIsVideoMuted(el.muted);
  };

  const applyLandingSeek = (val: number, scrubbing: boolean) => {
    setIsVideoScrubbing(scrubbing);
    setVideoCurrentTime(val);
    if (videoRef.current && Number.isFinite(val)) {
      videoRef.current.currentTime = val;
    }
  };

  const handleLandingFullscreen = () => {
    const box = videoBoxRef.current;
    const vid = videoRef.current as any;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else if (box?.requestFullscreen) {
      box.requestFullscreen().catch(() => {});
    } else if (vid?.webkitEnterFullscreen) {
      vid.webkitEnterFullscreen();
    }
  };

  const handleLogin = onPill1Click || onOpenLogin;
  const handleRegister = onPill2Click || onOpenRegister;

  const isDefaultDanaSubheadline =
    !cfg.hero_subheadline ||
    cfg.hero_subheadline.toLowerCase().includes("e-wallet") ||
    cfg.hero_subheadline.toLowerCase().includes("via dana");

  const videoUrl = (cfg.landing_video_url || "/cara-kerja.mp4").trim() || "/cara-kerja.mp4";
  const video = parseCmsVideo(videoUrl);
  const youtubeEmbedUrl = video?.type === "youtube" ? `https://www.youtube-nocookie.com/embed/${video.id}?rel=0` : null;

  // Rotate live payout feed card smoothly
  useEffect(() => {
    const timer = window.setInterval(() => {
      setFeedIdx((prev) => (prev + 1) % LIVE_FEED_ITEMS.length);
    }, 3800);
    return () => window.clearInterval(timer);
  }, []);

  // Auto-play video with sound; if browser blocks unmuted autoplay, fallback to muted autoplay
  // and immediately unmute on the user's very first interaction anywhere on the page.
  useEffect(() => {
    const el = videoRef.current;
    if (!el || youtubeEmbedUrl) return;

    let cancelled = false;
    const unlockSound = () => {
      if (!videoRef.current) return;
      videoRef.current.muted = false;
      videoRef.current.volume = 1;
      videoRef.current.play().catch(() => {});
      setIsVideoMuted(false);
    };

    const tryAutoplayWithSound = async () => {
      try {
        el.muted = false;
        el.volume = 1;
        await el.play();
        if (!cancelled) setIsVideoMuted(false);
      } catch {
        try {
          el.muted = true;
          await el.play();
          if (!cancelled) setIsVideoMuted(true);
          window.addEventListener("pointerdown", unlockSound, { once: true });
          window.addEventListener("keydown", unlockSound, { once: true });
          window.addEventListener("touchstart", unlockSound, { once: true });
        } catch {}
      }
    };

    tryAutoplayWithSound();

    return () => {
      cancelled = true;
      window.removeEventListener("pointerdown", unlockSound);
      window.removeEventListener("keydown", unlockSound);
      window.removeEventListener("touchstart", unlockSound);
    };
  }, [videoUrl, youtubeEmbedUrl]);

  useEffect(() => {
    if (typeof window !== "undefined" && wrapperRef.current) {
      const ctx = gsap.context(() => {
        if (isOnePage) {
          gsap.fromTo(
            giantTextRef.current,
            { y: "4vh", scale: 0.92, opacity: 0 },
            { y: "0vh", scale: 1, opacity: 1, duration: 1.2, ease: "power2.out" }
          );

          if (heroLeftRef.current) {
            gsap.fromTo(
              heroLeftRef.current,
              { x: -30, opacity: 0 },
              { x: 0, opacity: 1, duration: 0.9, ease: "power3.out" }
            );
          }

          if (heroRightRef.current) {
            gsap.fromTo(
              heroRightRef.current,
              { x: 30, opacity: 0 },
              { x: 0, opacity: 1, duration: 0.9, delay: 0.15, ease: "power3.out" }
            );
          }
        } else {
          gsap.fromTo(
            giantTextRef.current,
            { y: "8vh", scale: 0.85, opacity: 0 },
            {
              y: "0vh",
              scale: 1,
              opacity: 1,
              ease: "power1.out",
              scrollTrigger: {
                trigger: wrapperRef.current,
                start: "top 80%",
                end: "bottom bottom",
                scrub: 1,
              },
            }
          );
        }
      }, wrapperRef);

      return () => ctx.revert();
    }
  }, [isOnePage]);

  const activeFeed = LIVE_FEED_ITEMS[feedIdx];

  const footerContent = (
    <footer
      className={cn(
        "flex min-h-dvh w-full flex-col justify-between overflow-x-hidden bg-[#07080d] text-[#f8fafc] cinematic-footer-wrapper select-none",
        isOnePage ? "relative" : "fixed bottom-0 left-0 min-h-screen"
      )}
    >
      {/* Ambient Light & Grid Background */}
      <div className="footer-aurora absolute left-1/2 top-1/2 h-[70vh] w-[88vw] -translate-x-1/2 -translate-y-1/2 animate-footer-breathe rounded-[50%] blur-[95px] pointer-events-none z-0" />
      <div className="footer-bg-grid absolute inset-0 z-0 pointer-events-none" />

      {/* Giant background outline text at bottom */}
      <div
        ref={giantTextRef}
        className="footer-giant-bg-text absolute -bottom-[1.5vh] sm:-bottom-[2vh] left-1/2 -translate-x-1/2 whitespace-nowrap z-0 pointer-events-none select-none text-center"
      >
        {giantText}
      </div>

      {/* 1. Diagonal Sleek Marquee (Top of view) */}
      <div className="absolute top-6 sm:top-10 left-0 w-full overflow-hidden border-y border-white/10 bg-[#0b0d14]/80 backdrop-blur-md py-2.5 sm:py-3.5 z-10 -rotate-2 scale-110 shadow-2xl">
        <div className="flex w-max animate-footer-scroll-marquee text-[11px] md:text-sm font-extrabold tracking-[0.24em] text-zinc-200 uppercase">
          <MarqueeItem text={cfg.marquee_text} />
          <MarqueeItem text={cfg.marquee_text} />
        </div>
      </div>

      {/* Pengumuman Badge (di bawah iklan berjalan & di tengah) */}
      {cfg.badge_status_active !== false && (
        <div className="relative z-20 w-full flex justify-center px-4 pt-24 sm:pt-28 md:pt-32">
          <div className="inline-flex items-center gap-2 rounded-full border border-amber-400/35 bg-gradient-to-r from-amber-950/85 via-amber-900/55 to-amber-950/85 px-4 py-1.5 text-xs font-bold text-amber-300 shadow-[0_0_20px_-4px_rgba(245,158,11,0.35)] backdrop-blur-md">
            <span className="relative flex size-2 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
              <span className="relative inline-flex size-2 rounded-full bg-amber-400" />
            </span>
            <Wrench className="size-3.5 text-amber-300 shrink-0" />
            <span className="tracking-wide text-[11px] sm:text-xs">
              {cfg.badge_status_text || "Platform sedang dalam tahap pengembangan"}
            </span>
          </div>
        </div>
      )}

      {/* 2. Main Center / Hero Content Area */}
      <div
        className={cn(
          "relative z-10 flex flex-1 items-center justify-center px-4 sm:px-10 lg:px-16 pb-10 sm:pb-14 w-full max-w-7xl mx-auto",
          cfg.badge_status_active !== false ? "pt-6 sm:pt-8" : "pt-22 sm:pt-26"
        )}
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-10 items-center w-full">
          {/* SISI KIRI: Headline, Value Strip & Action Buttons */}
          <div
            ref={heroLeftRef}
            className="lg:col-span-6 flex flex-col items-center lg:items-start text-center lg:text-left"
          >
            {/* Top Micro-Badges */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-2.5 mb-5">
              <div className="inline-flex items-center gap-2.5 rounded-full border border-sky-400/30 bg-sky-950/50 px-4 py-1.5 backdrop-blur-md shadow-[0_0_24px_-4px_rgba(56,189,248,0.3)]">
                <span className="relative flex size-2">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-sky-400 opacity-75" />
                  <span className="relative inline-flex size-2 rounded-full bg-sky-400" />
                </span>
                <span className="text-xs font-bold text-sky-200 tracking-wide">
                  {cfg.platform_badge || "Platform Setor Gmail Terpercaya 2026"}
                </span>
              </div>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3.5 py-1.5 text-xs font-semibold text-zinc-300 backdrop-blur-md">
                <ShieldCheck className="size-3.5 text-emerald-400" />
                SSL &amp; Anti-Fraud
              </span>
            </div>

            {/* Headline */}
            <h1 className="text-4xl sm:text-6xl lg:text-[4.25rem] font-black tracking-tight leading-[1.06] mb-5">
              <span className="block footer-text-glow">
                {cfg.hero_headline_1 || "Ubah Akun"}
              </span>
              <span className="block footer-text-glow mt-1 sm:mt-1.5">
                {(() => {
                  const line2 = cfg.hero_headline_2 || "Gmail Jadi";
                  const parts = line2.split(/(gmail)/i);
                  return parts.map((part, i) =>
                    part.toLowerCase() === "gmail" ? (
                      <React.Fragment key={i}>
                        <span className="text-[#EA4335] drop-shadow-[0_0_24px_rgba(234,67,53,0.45)]">
                          {part[0]}
                        </span>
                        {part.slice(1)}
                      </React.Fragment>
                    ) : (
                      <React.Fragment key={i}>{part}</React.Fragment>
                    )
                  );
                })()}
              </span>
              <span className="inline-block mt-1 sm:mt-1.5 px-1 pb-2.5 sm:pb-3 leading-[1.18] bg-gradient-to-r from-sky-300 via-cyan-300 to-blue-500 bg-clip-text text-transparent drop-shadow-[0_0_38px_rgba(56,189,248,0.55)]">
                {cfg.hero_headline_3 || "Penghasilan"}
              </span>
            </h1>

            {/* Subtitle */}
            <p className="text-sm sm:text-base text-zinc-300/90 max-w-lg mb-7 leading-relaxed whitespace-pre-line">
              {isDefaultDanaSubheadline ? (
                <>
                  <span>Setor Gmail dan dapatkan saldo</span>
                  <span className="mt-1.5 flex flex-wrap items-center justify-center lg:justify-start gap-2">
                    <span>Pencairan instan via</span>
                    <DanaLogoInline />
                  </span>
                </>
              ) : (
                cfg.hero_subheadline
              )}
            </p>

            {/* Action Buttons: Daftar Gratis (Primary) & Masuk (Glass) */}
            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-3.5 w-full">
              <MagneticButton
                as={handleRegister ? "button" : "a"}
                href={handleRegister ? undefined : "#daftar"}
                onClick={handleRegister}
                type={handleRegister ? "button" : undefined}
                className="btn-shimmer footer-primary-cta px-7 sm:px-9 py-3.5 sm:py-4 rounded-full font-extrabold text-sm sm:text-base flex items-center gap-2.5 group"
              >
                <UserPlus className="w-4.5 h-4.5 text-white" />
                <span>Daftar Gratis</span>
                <ArrowRight className="w-4 h-4 text-white/90 transition-transform duration-300 group-hover:translate-x-1" />
              </MagneticButton>

              <MagneticButton
                as={handleLogin ? "button" : "a"}
                href={handleLogin ? undefined : "#login"}
                onClick={handleLogin}
                type={handleLogin ? "button" : undefined}
                className="footer-glass-pill px-7 sm:px-8 py-3.5 sm:py-4 rounded-full font-bold text-sm sm:text-base flex items-center gap-2.5 group border-white/15 hover:border-sky-400/40"
              >
                <LogIn className="w-4.5 h-4.5 text-sky-400 group-hover:text-white transition-colors" />
                <span>Masuk</span>
              </MagneticButton>
            </div>
          </div>

          {/* SISI KANAN: Interactive Video Cara Kerja Showcase */}
          <div
            ref={heroRightRef}
            className="lg:col-span-6 relative flex items-center justify-center py-4 sm:py-6"
          >
            <div className="relative w-full max-w-[460px] sm:max-w-[520px] mx-auto px-1 sm:px-0 flex flex-col">
              {/* 2 Kartu Info di Atas Kiri & Kanan (menempel sedikit di tepi atas video) */}
              <div className="relative z-20 -mb-3.5 px-2 sm:px-3 flex items-center justify-between gap-2.5 sm:gap-4 pointer-events-none">
                {/* Kiri Atas: Jumlah Member */}
                <div className="animate-float-1 floating-showcase-card rounded-2xl p-2 sm:p-2.5 flex items-center gap-2 sm:gap-2.5 pointer-events-auto">
                  <div className="flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/25">
                    <Users className="size-4 sm:size-4.5" />
                  </div>
                  <div className="text-left">
                    <div className="text-[11px] sm:text-xs font-extrabold text-white">
                      3.5K+ Member
                    </div>
                    <div className="text-[10px] font-semibold text-sky-400">
                      Aktif menyetor
                    </div>
                  </div>
                </div>

                {/* Kanan Atas: Saldo Cair DANA */}
                <div className="animate-float-2 floating-showcase-card rounded-2xl p-2 sm:p-2.5 flex items-center gap-2 sm:gap-2.5 pointer-events-auto">
                  <div className="flex size-8 sm:size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/25">
                    <Banknote className="size-4 sm:size-4.5" />
                  </div>
                  <div className="text-left">
                    <div className="text-[11px] sm:text-xs font-extrabold text-white tabular-nums">
                      {activeFeed.amount}
                    </div>
                    <div className="text-[10px] font-semibold text-emerald-400 flex items-center gap-1">
                      <Clock className="size-2.5" /> {activeFeed.detail}
                    </div>
                  </div>
                </div>
              </div>

              {/* Center Main Card: Video Cara Kerja (1 border luar terang saja, autoplay + auto suara) */}
              <div
                ref={videoBoxRef}
                className="floating-showcase-card rounded-3xl overflow-hidden relative z-10 bg-[#07080d]"
              >
                {youtubeEmbedUrl ? (
                  <div className="aspect-video w-full">
                    <iframe
                      src={youtubeEmbedUrl}
                      title="Video Cara Kerja Setor Gmail"
                      className="h-full w-full block"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                      allowFullScreen
                    />
                  </div>
                ) : (
                  <>
                    <div
                      className="relative aspect-video w-full cursor-pointer bg-black"
                      onClick={toggleLandingVideoPlay}
                    >
                      <video
                        ref={videoRef}
                        key={videoUrl}
                        src={videoUrl}
                        autoPlay
                        loop
                        playsInline
                        preload="auto"
                        onLoadedMetadata={(e) => {
                          if (Number.isFinite(e.currentTarget.duration)) {
                            setVideoDuration(e.currentTarget.duration);
                          }
                        }}
                        onDurationChange={(e) => {
                          if (Number.isFinite(e.currentTarget.duration)) {
                            setVideoDuration(e.currentTarget.duration);
                          }
                        }}
                        onTimeUpdate={(e) => {
                          if (!isVideoScrubbing) {
                            setVideoCurrentTime(e.currentTarget.currentTime);
                          }
                        }}
                        onPlay={() => setIsVideoPlaying(true)}
                        onPause={() => setIsVideoPlaying(false)}
                        onVolumeChange={(e) => setIsVideoMuted(e.currentTarget.muted)}
                        className="h-full w-full object-cover block"
                      />
                      {isVideoMuted && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!videoRef.current) return;
                            videoRef.current.muted = false;
                            videoRef.current.volume = 1;
                            videoRef.current.play().catch(() => {});
                            setIsVideoMuted(false);
                          }}
                          className="absolute bottom-3 right-3 z-20 inline-flex items-center gap-1.5 rounded-full bg-black/75 hover:bg-black/90 border border-sky-400/50 px-3 py-1.5 text-[11px] font-bold text-sky-200 backdrop-blur-md shadow-lg transition-all cursor-pointer"
                        >
                          <span>🔊 Aktifkan Suara</span>
                        </button>
                      )}
                    </div>

                    <div className="bg-[#0b0e17] border-t border-white/10 px-3 sm:px-4 py-2 space-y-1">
                      <SakugaSlider
                        label="Geser timeline video cara kerja"
                        min={0}
                        max={videoDuration > 0 ? Number(videoDuration.toFixed(2)) : 60}
                        step={0.1}
                        value={Number(videoCurrentTime.toFixed(1))}
                        unit=""
                        hideValueBubble
                        onValueInput={(val) => applyLandingSeek(val, true)}
                        onValueChange={(val) => applyLandingSeek(val, false)}
                        className="sk-slider-full"
                      />
                      <div className="flex items-center justify-between gap-2 text-xs text-zinc-200">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={toggleLandingVideoPlay}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-white transition-colors cursor-pointer"
                            aria-label={isVideoPlaying ? "Jeda video" : "Putar video"}
                            title={isVideoPlaying ? "Pause" : "Play"}
                          >
                            {isVideoPlaying ? (
                              <Pause className="size-4" />
                            ) : (
                              <Play className="size-4 fill-white" />
                            )}
                          </button>
                          <span className="font-mono text-[11px] sm:text-xs text-zinc-300 tabular-nums">
                            <strong className="text-white">
                              {formatShowcaseTime(videoCurrentTime)}
                            </strong>
                            <span className="text-zinc-500">
                              {" "}
                              / {formatShowcaseTime(videoDuration || 0)}
                            </span>
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={toggleLandingVideoMute}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white transition-colors cursor-pointer"
                            aria-label={isVideoMuted ? "Nyalakan suara" : "Bisukan suara"}
                            title={isVideoMuted ? "Nyalakan suara" : "Bisukan suara"}
                          >
                            {isVideoMuted ? (
                              <VolumeX className="size-4 text-rose-400" />
                            ) : (
                              <Volume2 className="size-4" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={handleLandingFullscreen}
                            className="p-1.5 rounded-lg bg-white/5 hover:bg-white/15 text-zinc-300 hover:text-white transition-colors cursor-pointer"
                            aria-label="Layar penuh"
                            title="Layar penuh"
                          >
                            <Maximize className="size-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* 3. Bottom Bar */}
      <div className="relative z-20 w-full pb-6 px-5 md:px-10 flex flex-col sm:flex-row justify-between items-center gap-4">
        {/* Pojok Kiri Bawah: Brand Setor Gmail (dipindahkan dari tengah) */}
        <div className="footer-glass-pill px-4 py-2.5 rounded-2xl flex items-center gap-3 cursor-default border-white/10 shadow-lg">
          <div className="relative flex size-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-tr from-sky-500 via-sky-400 to-blue-600 shadow-md shadow-sky-500/30 p-1.5 overflow-hidden">
            <img
              src="/envelope-icon.png"
              alt="Logo Setor Gmail"
              className="size-full object-contain drop-shadow-[0_2px_6px_rgba(0,0,0,0.3)]"
            />
          </div>
          <div className="text-left">
            <div className="text-sm font-black text-white tracking-tight leading-none">
              Setor Gmail
            </div>
            <div className="mt-1 text-[10px] text-zinc-400 flex items-center gap-1 leading-none">
              <span>Generate gmail</span>
              <span className="text-sky-400 font-bold">✦</span>
              <span>Buat gmail</span>
              <span className="text-sky-400 font-bold">✦</span>
              <span>Langsung cair</span>
            </div>
          </div>
        </div>

        {/* Pojok Kanan Bawah: Tech Stack Logos + Crafted by */}
        <div className="flex flex-wrap justify-center sm:justify-end items-center gap-2">
          {/* DANA Protection */}
          <div className="footer-glass-pill px-3.5 py-2 rounded-full flex items-center gap-1.5 cursor-default border-[#118EEA]/35 shadow-lg">
            <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M8.5 10V7.5a3.5 3.5 0 1 1 7 0V10"
                stroke="#118EEA"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
              <circle cx="12" cy="14.8" r="6.5" fill="#118EEA" />
              <path
                d="M8.4 13.8c1.5-.9 3.3-.9 4.8 0 1 .6 1.8.6 2.5.2v2.1c-.7.4-1.5.4-2.5-.2-1.5-.9-3.3-.9-4.8 0v-2.1Z"
                fill="#FFFFFF"
              />
            </svg>
            <span className="text-[#38bdf8] text-[11px] font-extrabold tracking-wide uppercase">
              DANA Protection
            </span>
          </div>

          {/* Cloudflare */}
          <div className="footer-glass-pill px-3.5 py-2 rounded-full flex items-center gap-1.5 cursor-default border-white/10 shadow-lg">
            <svg className="size-4 shrink-0" viewBox="0 0 64 32" fill="none" aria-hidden="true">
              <path
                d="M44.3 25.4H14.5c-4.3 0-7.8-3.4-7.8-7.7 0-3.8 2.8-7 6.5-7.6C14.7 5.7 19 2.6 24 2.6c5.8 0 10.6 4.4 11.2 10 .9-.4 1.9-.6 3-.6 3.7 0 6.7 2.8 7 6.4 3 .5 5.3 3.1 5.3 6.2 0 .3 0 .5-.1.8H44.3z"
                fill="#F38020"
              />
              <path
                d="M47.4 18.6c-.4 0-.9.1-1.3.2-.5-3.3-3.4-5.8-6.8-5.8-1 0-2 .2-2.8.6-.4.2-.7.6-.6 1.1l.4 2.6c.1.7.7 1.2 1.4 1.2h10.8c2.2 0 4 1.7 4.2 3.9h3.9c.1-.3.1-.6.1-.9 0-3.5-2.8-6.3-6.3-6.3-1.1 0-2.1.3-3 .8v2.6z"
                fill="#FAAE40"
              />
            </svg>
            <span className="text-zinc-200 text-xs font-bold tracking-wide">Cloudflare</span>
          </div>

          {/* Supabase */}
          <div className="footer-glass-pill px-3.5 py-2 rounded-full flex items-center gap-1.5 cursor-default border-white/10 shadow-lg">
            <svg className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M13.5 21.3c-.6.7-1.8.3-1.8-.6V13h7.1c1 0 1.6 1.2.9 2l-6.2 6.3Z"
                fill="#3ECF8E"
              />
              <path
                d="M10.5 2.7c.6-.7 1.8-.3 1.8.6V11H5.2c-1 0-1.6-1.2-.9-2l6.2-6.3Z"
                fill="#24B47E"
              />
            </svg>
            <span className="text-zinc-200 text-xs font-bold tracking-wide">Supabase</span>
          </div>

          {/* Google Cloud */}
          <div className="footer-glass-pill px-3.5 py-2 rounded-full flex items-center gap-1.5 cursor-default border-white/10 shadow-lg">
            <svg className="size-4 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path d="M12.2 6.8a4.6 4.6 0 0 1 3.3 1.4l2.1-2.1A7.5 7.5 0 0 0 5.4 9.5l2.8.8a4.6 4.6 0 0 1 4-3.5Z" fill="#EA4335" />
              <path d="M18.6 10.6a4.4 4.4 0 0 0-1-4.5l-2.1 2.1a2.6 2.6 0 0 1 .7 1.8v.4h1.6a2.4 2.4 0 0 1 0 4.8h-5.6v2.8h5.6a5.2 5.2 0 0 0 .8-10.3Z" fill="#4285F4" />
              <path d="M7.6 18h4.6v-2.8H7.6a2.3 2.3 0 0 1-1.6-.7l-2 2A5.1 5.1 0 0 0 7.6 18Z" fill="#34A853" />
              <path d="M7.6 10.4a2.4 2.4 0 0 0-.6.1L5.4 9.5a5.1 5.1 0 0 0-1.4 7l2-2a2.3 2.3 0 0 1 1.6-4.1Z" fill="#FBBC05" />
            </svg>
            <span className="text-zinc-200 text-xs font-bold tracking-wide">Google Cloud</span>
          </div>

          {/* Resend */}
          <div className="footer-glass-pill px-3.5 py-2 rounded-full flex items-center gap-1.5 cursor-default border-white/10 shadow-lg">
            <svg className="size-3.5 shrink-0" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M5 4h8.2a5.3 5.3 0 0 1 2.4 10L20 20h-4.1l-3.9-5.3H8.5V20H5V4Zm3.5 3.1v4.6h4.4a2.3 2.3 0 1 0 0-4.6H8.5Z"
                fill="#FFFFFF"
              />
            </svg>
            <span className="text-zinc-200 text-xs font-bold tracking-wide">Resend</span>
          </div>

          {/* Crafted by */}
          <div className="footer-glass-pill px-4 py-2 rounded-full flex items-center gap-1.5 cursor-default border-white/10 shadow-lg">
            <span className="text-zinc-400 text-[10px] md:text-xs font-semibold uppercase tracking-wider">
              Crafted by
            </span>
            <span className="font-black text-xs md:text-sm tracking-normal ml-0.5 bg-gradient-to-r from-sky-300 to-blue-400 bg-clip-text text-transparent">
              {craftedByText}
            </span>
          </div>
        </div>
      </div>
    </footer>
  );

  return (
    <>
      <style>{STYLES}</style>
      {isOnePage ? (
        <div ref={wrapperRef} className="relative min-h-dvh w-full overflow-x-hidden bg-[#07080d]">
          {footerContent}
        </div>
      ) : (
        <div
          ref={wrapperRef}
          className="relative h-screen w-full bg-[#07080d]"
          style={{ clipPath: "polygon(0% 0, 100% 0%, 100% 100%, 0 100%)" }}
        >
          {footerContent}
        </div>
      )}
    </>
  );
}

export default CinematicFooter;
