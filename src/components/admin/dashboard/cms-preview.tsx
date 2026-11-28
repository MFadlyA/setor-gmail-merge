"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { parseCmsVideo } from "@/lib/cms-video";

export function CmsPreviewFrame({ mobile, field, children }: { mobile: boolean; field: string; children: ReactNode }) {
  const host = useRef<HTMLDivElement>(null);
  const [available, setAvailable] = useState(0);
  const width = mobile ? 390 : 1280;
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setAvailable(entry.contentRect.width));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={host} className="w-full overflow-hidden">
    {field && <style>{`[data-cms-fields~="${field}"] { outline: 2px solid #38bdf8; outline-offset: 2px; }`}</style>}
    <div title="Preview saja" className={`mx-auto overflow-hidden border-zinc-800 bg-[#07080d] shadow-2xl ${mobile ? "rounded-[38px] border-[6px] p-2" : "rounded-2xl border"}`}
      style={{ width, zoom: available ? Math.min(1, available / width) : 1 }}>
      {children}
    </div>
  </div>;
}

export function VideoSample({ value }: { value: string }) {
  const video = parseCmsVideo(value);
  const [duration, setDuration] = useState("");
  const [failed, setFailed] = useState(false);
  if (!video) return <p role="alert" className="text-xs text-rose-300">Masukkan URL video MP4, WebM, atau YouTube yang valid.</p>;
  if (failed) return <p className="text-xs text-zinc-400">Pratinjau video tidak dapat dimuat.</p>;
  if (video.type === "youtube") return <img src={`https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`} alt="Thumbnail YouTube" onError={() => setFailed(true)} className="w-36 rounded-lg" />;
  return <figure className="space-y-1"><video muted playsInline preload="metadata" src={video.src} className="w-36 rounded-lg"
    onError={() => setFailed(true)} onLoadedMetadata={e => {
      const seconds = Math.floor(e.currentTarget.duration);
      if (Number.isFinite(seconds)) setDuration(`${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`);
    }} />{duration && <figcaption className="text-xs text-zinc-400">Durasi {duration}</figcaption>}</figure>;
}
