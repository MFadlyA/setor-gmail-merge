"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

interface Turnstile {
  render(node: HTMLElement, options: Record<string, unknown>): string;
  remove(id: string): void;
}

export function TurnstileWidget({ action }: { action: "login" | "register" | "forgot" }) {
  const host = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);
  const [message, setMessage] = useState("Memuat verifikasi Cloudflare…");
  const failed = "Verifikasi belum tersedia. Periksa koneksi atau pemblokir konten, lalu muat ulang halaman.";
  useEffect(() => {
    const api = (window as Window & { turnstile?: Turnstile }).turnstile;
    if (!ready || !api || !host.current) {
      const timeout = setTimeout(() => setMessage(failed), 12000);
      return () => clearTimeout(timeout);
    }
    const id = api.render(host.current, {
      sitekey: "0x4AAAAAAGXcKVupwAJ_t7Lj", action, theme: "dark", size: "flexible",
      callback: () => setMessage(""),
      "error-callback": () => setMessage(failed),
      "expired-callback": () => setMessage("Verifikasi kedaluwarsa. Tunggu verifikasi baru."),
      "timeout-callback": () => setMessage("Verifikasi terhenti. Coba kembali pada widget."),
    });
    return () => api.remove(id);
  }, [ready, action]);
  return <>
    <Script src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
      onReady={() => setReady(true)} onError={() => setMessage(failed)} />
    <div ref={host} />
    {message && <p role="status" className="text-xs text-zinc-300">{message}</p>}
  </>;
}
