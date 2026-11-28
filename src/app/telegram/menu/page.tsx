"use client";

import Script from "next/script";
import { useEffect, useState } from "react";
import { TELEGRAM_BOT_URL } from "@/lib/telegram-bot/public";

interface Summary { name: string; balance: number; pending: number; issues: number; accepted: number }

const links = [
  { label: "Setor Gmail", href: "/telegram/setor" },
  { label: "Riwayat", href: TELEGRAM_BOT_URL + "?start=menu_riwayat" },
  { label: "Lapor", href: TELEGRAM_BOT_URL + "?start=menu_lapor" },
  { label: "FAQ", href: TELEGRAM_BOT_URL + "?start=menu_faq" },
];

export default function TelegramMenuPage() {
  const [ready, setReady] = useState(false);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!ready) return;
    const app = window.Telegram?.WebApp;
    app?.ready?.();
    app?.expand?.();
    const initData = app?.initData;
    if (!initData) {
      setError("Buka Menu Utama dari percakapan dengan bot Telegram.");
      return;
    }
    const abort = new AbortController();
    setError("");
    fetch("/api/telegram/miniapp/menu", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ initData }), cache: "no-store", signal: abort.signal })
      .then(async response => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Ringkasan gagal dimuat.");
        if (!abort.signal.aborted) setSummary(data);
      })
      .catch(err => { if (!abort.signal.aborted) setError(err instanceof Error ? err.message : "Koneksi terputus."); });
    return () => abort.abort();
  }, [ready, attempt]);

  const openChat = (event: React.MouseEvent<HTMLAnchorElement>) => {
    const app = window.Telegram?.WebApp;
    if (app?.openTelegramLink && event.currentTarget.origin === "https://t.me") {
      event.preventDefault();
      app.openTelegramLink(event.currentTarget.href);
      app.close?.();
    }
  };

  return <main className="mx-auto min-h-screen max-w-md space-y-5 bg-zinc-950 p-5 text-zinc-100">
    <Script src="https://telegram.org/js/telegram-web-app.js" onReady={() => setReady(true)}
      onError={() => setError("Telegram gagal dimuat. Periksa koneksi dan buka kembali menu.")} />
    <h1 className="text-xl font-bold">Menu Utama</h1>
    {error ? <div role="alert" className="space-y-3 text-sm"><p>{error}</p>
      <a href={TELEGRAM_BOT_URL + "?start=menu"} onClick={openChat} className="mr-4 text-sky-300">Buka bot</a>
      <button type="button" onClick={() => ready ? setAttempt(n => n + 1) : location.reload()} className="text-zinc-300 underline">Coba lagi</button>
    </div> : !summary ? <p role="status">Memuat ringkasan…</p> : <>
      <section className="space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
        <p className="text-sm text-zinc-400">Saldo {summary.name}</p>
        <p className="text-3xl font-bold">Rp {summary.balance.toLocaleString("id-ID")}</p>
        <a href={TELEGRAM_BOT_URL + "?start=menu_wd"} onClick={openChat} className="inline-block rounded-xl bg-sky-600 px-4 py-2 text-sm font-semibold">Tarik saldo</a>
      </section>
      <dl className="grid grid-cols-3 gap-2 text-sm">{([["Dicek", summary.pending], ["Butuh tindakan", summary.issues], ["Diterima", summary.accepted]] as const).map(([label, count]) =>
        <div key={label} className="rounded-xl border border-zinc-800 p-3"><dt className="text-xs text-zinc-400">{label}</dt><dd className="text-lg font-bold">{count}</dd></div>)}</dl>
      <nav className="grid grid-cols-2 gap-2">{links.map(link =>
        <a key={link.label} href={link.href} onClick={openChat} className="rounded-xl border border-zinc-800 bg-zinc-900 px-4 py-3 text-sm font-semibold">{link.label}</a>)}</nav>
    </>}
  </main>;
}
