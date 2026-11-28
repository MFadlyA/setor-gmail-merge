"use client";

import * as React from "react";
import Script from "next/script";
import { TELEGRAM_BOT_USERNAME } from "@/lib/telegram-bot/public";
import {
  ShieldCheck,
  Plus,
  Trash2,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  Loader2,
  KeyRound,
  Mail,
} from "lucide-react";

interface AccountItem {
  id: string;
  email: string;
  password: string;
  totp_secret: string;
}

declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData?: string;
        ready?: () => void;
        expand?: () => void;
        close?: () => void;
        openTelegramLink?: (url: string) => void;
      };
    };
  }
}

function makeRow(email = "", password = ""): AccountItem {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    email,
    password,
    totp_secret: "",
  };
}

function formatRp(n: number): string {
  return `Rp${Math.floor(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, ".")}`;
}

function MiniAppSetorForm() {
  const [categoryId, setCategoryId] = React.useState<"good" | "bebas">("good");
  const [rows, setRows] = React.useState<AccountItem[]>(() => [makeRow()]);
  const [contactInfo, setContactInfo] = React.useState("");
  const [showPasswords, setShowPasswords] = React.useState(false);

  const [freshPrice, setFreshPrice] = React.useState(1500);
  const [bebasPrice, setBebasPrice] = React.useState(1000);
  const [defaultPassword, setDefaultPassword] = React.useState("winter1212");

  const [initData, setInitData] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [submittedCount, setSubmittedCount] = React.useState<number | null>(null);

  React.useEffect(() => {
    if (typeof window === "undefined") return;

    const params = new URLSearchParams(window.location.search);
    const catParam = params.get("cat") === "bebas" ? "bebas" : "good";
    setCategoryId(catParam);

    const emailsParam = params.get("emails") || "";
    const parsedEmails = emailsParam
      .split(/[\s,;]+/)
      .map((e) => e.trim().toLowerCase())
      .filter((e) => e.endsWith("@gmail.com"))
      .slice(0, 10);

    if (parsedEmails.length > 0) {
      setRows(parsedEmails.map((em) => makeRow(em)));
    }

    const syncWebApp = () => {
      const wa = window.Telegram?.WebApp;
      if (wa) {
        wa.ready?.();
        wa.expand?.();
        if (wa.initData) {
          setInitData(wa.initData);
        }
      }
    };

    syncWebApp();
    const timer = window.setTimeout(syncWebApp, 350);

    fetch("/api/site-config", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        const cfg = json?.config || json;
        if (cfg) {
          if (Number(cfg.price_per_gmail) > 0) setFreshPrice(Number(cfg.price_per_gmail));
          if (Number(cfg.price_bebas) > 0) setBebasPrice(Number(cfg.price_bebas));
          if (typeof cfg.default_password === "string" && cfg.default_password.trim()) {
            setDefaultPassword(cfg.default_password.trim());
          }
        }
      })
      .catch(() => {});

    return () => window.clearTimeout(timer);
  }, []);

  const updateRow = (id: string, field: keyof Omit<AccountItem, "id">, value: string) => {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, [field]: value } : r)));
  };

  const addRow = () => {
    if (rows.length >= 10) return;
    setRows((prev) => [
      ...prev,
      makeRow("", categoryId === "good" ? defaultPassword : ""),
    ]);
  };

  const removeRow = (id: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.id !== id));
  };

  const applyDefaultPassToAll = () => {
    setRows((prev) => prev.map((r) => ({ ...r, password: defaultPassword })));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    const activeInitData = window.Telegram?.WebApp?.initData || initData;
    if (!activeInitData) {
      setErrorMsg(
        `Halaman ini wajib dibuka langsung melalui tombol Mini App di dalam bot @${TELEGRAM_BOT_USERNAME}.`
      );
      return;
    }

    const cleanedItems = rows.map((r) => ({
      email: r.email.trim().toLowerCase(),
      password: r.password.trim(),
      totp_secret: r.totp_secret.trim(),
    }));

    if (cleanedItems.some((it) => !it.email.endsWith("@gmail.com"))) {
      setErrorMsg("Pastikan seluruh alamat email berakhiran @gmail.com.");
      return;
    }
    if (cleanedItems.some((it) => !it.password)) {
      setErrorMsg("Wajib mengisi password untuk setiap akun Gmail.");
      return;
    }
    if (cleanedItems.some((it) => !it.totp_secret)) {
      setErrorMsg("Wajib mengisi Secret Key 2FA (Base32) untuk setiap akun Gmail.");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch("/api/telegram/miniapp/setor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          initData: activeInitData,
          categoryId,
          items: cleanedItems,
          contact_info: contactInfo.trim() || undefined,
        }),
      });

      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        insertedCount?: number;
        error?: string;
      } | null;

      if (!res.ok || !data?.success) {
        setErrorMsg(data?.error || "Gagal mengirim setoran Gmail.");
        return;
      }

      setSubmittedCount(data.insertedCount || cleanedItems.length);
    } catch {
      setErrorMsg("Terjadi gangguan jaringan saat mengirim setoran.");
    } finally {
      setIsSubmitting(false);
    }
  };

  const currentPrice = categoryId === "good" ? freshPrice : bebasPrice;

  if (submittedCount !== null) {
    return (
      <div className="min-h-dvh bg-[#09090b] text-white flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl border border-emerald-500/30 bg-[#121217] p-6 text-center space-y-4 shadow-2xl">
          <CheckCircle2 className="size-12 text-emerald-400 mx-auto" />
          <h1 className="text-lg font-extrabold">Setoran Berhasil Dikirim!</h1>
          <p className="text-xs text-zinc-300 leading-relaxed">
            <b>{submittedCount}</b> akun Gmail telah masuk ke antrean <b>Dicek</b>. Konfirmasi
            juga telah dikirim ke chat Telegram Anda.
          </p>
          <button
            type="button"
            onClick={() => {
              if (window.Telegram?.WebApp?.close) {
                window.Telegram.WebApp.close();
              }
            }}
            className="w-full h-11 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-bold text-sm transition cursor-pointer"
          >
            Selesai &amp; Kembali ke Bot
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-[#09090b] text-white px-4 py-5">
      <div className="mx-auto w-full max-w-lg space-y-4">
        {/* Header */}
        <div className="rounded-2xl border border-sky-500/25 bg-[#121217] p-4 flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 text-sky-400 border border-sky-500/30">
            <ShieldCheck className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold tracking-tight">
              Setor Gmail Aman (Mini App)
            </h1>
            <p className="mt-0.5 text-[11px] text-zinc-400 leading-relaxed">
              Password &amp; 2FA dikirim langsung terenkripsi via HTTPS ke server dan tidak
              pernah masuk ke riwayat chat Telegram.
            </p>
          </div>
        </div>

        {/* Category Switch */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => setCategoryId("good")}
            className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
              categoryId === "good"
                ? "border-sky-500 bg-sky-500/15 text-white"
                : "border-white/10 bg-[#121217] text-zinc-400"
            }`}
          >
            <div className="text-xs font-bold">Gmail Fresh</div>
            <div className="mt-0.5 text-sm font-black text-sky-400">
              {formatRp(freshPrice)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setCategoryId("bebas")}
            className={`rounded-2xl border p-3 text-left transition cursor-pointer ${
              categoryId === "bebas"
                ? "border-sky-500 bg-sky-500/15 text-white"
                : "border-white/10 bg-[#121217] text-zinc-400"
            }`}
          >
            <div className="text-xs font-bold">Gmail Lama</div>
            <div className="mt-0.5 text-sm font-black text-sky-400">
              {formatRp(bebasPrice)}
            </div>
          </button>
        </div>

        {categoryId === "good" && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#121217] px-3.5 py-2.5 text-xs">
            <span className="text-zinc-300">
              Password standar Fresh:{" "}
              <code className="font-mono font-bold text-sky-300">{defaultPassword}</code>
            </span>
            <button
              type="button"
              onClick={applyDefaultPassToAll}
              className="rounded-lg bg-sky-500/20 border border-sky-500/30 px-2.5 py-1 text-[11px] font-bold text-sky-300 hover:bg-sky-500/30 cursor-pointer shrink-0"
            >
              Isi Semua
            </button>
          </div>
        )}

        {errorMsg && (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-950/40 p-3.5 flex items-start gap-2.5 text-xs text-rose-200">
            <AlertCircle className="size-4 text-rose-400 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          <div className="flex items-center justify-between text-xs text-zinc-400 px-0.5">
            <span>Daftar Akun ({rows.length}/10)</span>
            <button
              type="button"
              onClick={() => setShowPasswords((v) => !v)}
              className="inline-flex items-center gap-1 text-sky-400 font-semibold cursor-pointer"
            >
              {showPasswords ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
              <span>{showPasswords ? "Sembunyikan Sandi" : "Tampilkan Sandi"}</span>
            </button>
          </div>

          {rows.map((row, idx) => (
            <div
              key={row.id}
              className="rounded-2xl border border-white/10 bg-[#121217] p-3.5 space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-zinc-400">
                  Akun #{idx + 1}
                </span>
                {rows.length > 1 && (
                  <button
                    type="button"
                    onClick={() => removeRow(row.id)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-rose-400 cursor-pointer"
                  >
                    <Trash2 className="size-3.5" />
                    Hapus
                  </button>
                )}
              </div>

              <div className="relative">
                <Mail className="size-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="email"
                  required
                  value={row.email}
                  onChange={(e) => updateRow(row.id, "email", e.target.value)}
                  placeholder="contoh@gmail.com"
                  className="w-full h-10 rounded-xl border border-white/10 bg-black/50 pl-9 pr-3 text-xs text-white placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
                />
              </div>

              <input
                type={showPasswords ? "text" : "password"}
                required
                autoComplete="off"
                value={row.password}
                onChange={(e) => updateRow(row.id, "password", e.target.value)}
                placeholder="Password Gmail"
                className="w-full h-10 rounded-xl border border-white/10 bg-black/50 px-3 text-xs text-white placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
              />

              <div className="relative">
                <KeyRound className="size-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  autoComplete="off"
                  value={row.totp_secret}
                  onChange={(e) => updateRow(row.id, "totp_secret", e.target.value)}
                  placeholder="Secret Key 2FA (Base32)"
                  className="w-full h-10 rounded-xl border border-white/10 bg-black/50 pl-9 pr-3 text-xs font-mono text-white placeholder:font-sans placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
          ))}

          {rows.length < 10 && (
            <button
              type="button"
              onClick={addRow}
              className="w-full h-10 rounded-xl border border-dashed border-white/20 bg-white/[0.02] hover:bg-white/[0.05] text-xs font-bold text-zinc-300 inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
            >
              <Plus className="size-4" />
              Tambah Akun Gmail
            </button>
          )}

          <div className="rounded-2xl border border-white/10 bg-[#121217] p-3.5 space-y-1.5">
            <label className="block text-[11px] font-bold text-zinc-300">
              Kontak (Opsional — Username Telegram / WhatsApp)
            </label>
            <input
              type="text"
              value={contactInfo}
              onChange={(e) => setContactInfo(e.target.value)}
              placeholder="@username atau 08xxxx"
              className="w-full h-10 rounded-xl border border-white/10 bg-black/50 px-3 text-xs text-white placeholder:text-zinc-500 focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#121217] px-4 py-3 flex items-center justify-between text-xs">
            <span className="text-zinc-400">Estimasi jika diterima ({rows.length} akun)</span>
            <span className="text-sm font-black text-emerald-400">
              {formatRp(rows.length * currentPrice)}
            </span>
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full h-12 rounded-2xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 text-white font-bold text-sm shadow-lg shadow-sky-500/25 inline-flex items-center justify-center gap-2 disabled:opacity-60 cursor-pointer"
          >
            {isSubmitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                <span>Mengirim Setoran...</span>
              </>
            ) : (
              <span>Kirim Setoran ({rows.length} Akun)</span>
            )}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function TelegramSetorMiniAppPage() {
  return (
    <>
      <Script
        src="https://telegram.org/js/telegram-web-app.js"
        strategy="beforeInteractive"
      />
      <MiniAppSetorForm />
    </>
  );
}
