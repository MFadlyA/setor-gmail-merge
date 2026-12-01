"use client";

import * as React from "react";
import { toast } from "sonner";
import { Send, CheckCircle2, ExternalLink, Unlink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { adminFetch } from "@/lib/api-client";
import { TELEGRAM_BOT_URL, TELEGRAM_BOT_USERNAME } from "@/lib/telegram-bot/public";
import { formatDateTime } from "@/lib/utils";

interface LinkStatusResponse {
  success: boolean;
  available?: boolean;
  linked?: boolean;
  linkedAt?: string | null;
  notifyTelegram?: boolean;
}

export function TelegramLinkCard({ compact = false }: { compact?: boolean }) {
  const [isLoading, setIsLoading] = React.useState(true);
  const [available, setAvailable] = React.useState(true);
  const [linked, setLinked] = React.useState(false);
  const [linkedAt, setLinkedAt] = React.useState<string | null>(null);
  const [notifyTelegram, setNotifyTelegram] = React.useState(true);
  const [code, setCode] = React.useState("");
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [isUpdatingToggle, setIsUpdatingToggle] = React.useState(false);

  const loadStatus = React.useCallback(async () => {
    try {
      const res = await adminFetch("/api/user/telegram/link", { cache: "no-store" });
      if (!res.ok) {
        setAvailable(false);
        return;
      }
      const data = (await res.json()) as LinkStatusResponse;
      if (data.available === false) {
        setAvailable(false);
        return;
      }
      setAvailable(true);
      setLinked(Boolean(data.linked));
      setLinkedAt(data.linkedAt || null);
      setNotifyTelegram(data.notifyTelegram !== false);
    } catch {
      setAvailable(false);
    } finally {
      setIsLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{6,10}$/.test(cleanCode) || isSubmitting) return;

    setIsSubmitting(true);
    try {
      const res = await adminFetch("/api/user/telegram/link", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: cleanCode }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
        linkedAt?: string;
      } | null;

      if (!res.ok || !data?.success) {
        toast.error("Gagal menghubungkan Telegram", {
          description: data?.error || "Silakan periksa kembali kode Anda.",
        });
        return;
      }

      setLinked(true);
      setLinkedAt(data.linkedAt || new Date().toISOString());
      setNotifyTelegram(true);
      setCode("");
      toast.success("Telegram berhasil terhubung", {
        description: "Notifikasi setoran dan penarikan akan dikirim ke Telegram Anda.",
      });
    } catch {
      toast.error("Gagal menghubungkan Telegram");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleNotify = async (nextValue: boolean) => {
    if (isUpdatingToggle) return;
    setIsUpdatingToggle(true);
    const prevValue = notifyTelegram;
    setNotifyTelegram(nextValue);

    try {
      const res = await adminFetch("/api/user/telegram/link", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ notifyTelegram: nextValue }),
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.success) {
        setNotifyTelegram(prevValue);
        toast.error("Gagal mengubah pengaturan notifikasi", {
          description: data?.error,
        });
        return;
      }

      toast.success(
        nextValue ? "Notifikasi Telegram diaktifkan" : "Notifikasi Telegram dinonaktifkan"
      );
    } catch {
      setNotifyTelegram(prevValue);
      toast.error("Gagal mengubah pengaturan notifikasi");
    } finally {
      setIsUpdatingToggle(false);
    }
  };

  const handleUnlink = async () => {
    if (isSubmitting) return;
    if (!window.confirm("Putuskan hubungan akun Telegram dari akun website ini?")) {
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await adminFetch("/api/user/telegram/link", {
        method: "DELETE",
      });
      const data = (await res.json().catch(() => null)) as {
        success?: boolean;
        error?: string;
      } | null;

      if (!res.ok || !data?.success) {
        toast.error("Gagal memutuskan Telegram", {
          description: data?.error,
        });
        return;
      }

      setLinked(false);
      setLinkedAt(null);
      toast.success("Hubungan Telegram diputus");
    } catch {
      toast.error("Gagal memutuskan Telegram");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (compact) {
    return (
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <Send className="size-3.5 text-[#229ED9] shrink-0" aria-hidden="true" />
            <span className="text-[0.74rem] font-extrabold text-white tracking-tight">
              Bot &amp; Notifikasi Telegram
            </span>
          </div>

          {!isLoading && available && linked ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-400">
              <CheckCircle2 className="size-2.5" />
              Terhubung
            </span>
          ) : !isLoading && available ? (
            <a
              href={TELEGRAM_BOT_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-[11px] font-bold text-[#38bdf8] hover:text-sky-300 hover:underline"
            >
              Buka @{TELEGRAM_BOT_USERNAME}
              <ExternalLink className="size-2.5" />
            </a>
          ) : null}
        </div>

        {!isLoading && available && !linked && (
          <div className="space-y-2">
            <p className="text-[11px] leading-relaxed text-zinc-300">
              Lebih praktis langsung dari chat! <span className="text-sky-300 font-semibold">Setor Gmail langsung lewat Telegram</span>, pantau status ACC &amp; cair DANA real-time tanpa perlu bolak-balik buka web.
            </p>
            <div className="flex flex-wrap gap-1.5 text-[10px] font-semibold">
              <span className="rounded-full border border-sky-400/25 bg-sky-500/10 px-2 py-0.5 text-sky-200">
                ⚡ Setor Gmail via Bot
              </span>
              <span className="rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2 py-0.5 text-emerald-200">
                🔔 Notif ACC &amp; WD Instan
              </span>
              <span className="rounded-full border border-indigo-400/25 bg-indigo-500/10 px-2 py-0.5 text-indigo-200">
                💸 Tarik Saldo di Chat
              </span>
            </div>
          </div>
        )}

        <div>
          {isLoading ? (
            <Skeleton className="h-9 w-full rounded-xl" />
          ) : !available ? (
            <p className="text-[11px] text-zinc-400">Segera hadir.</p>
          ) : linked ? (
            <div className="space-y-2">
              <p className="text-[11px] leading-relaxed text-zinc-300">
                Akun tersinkron ke{" "}
                <a
                  href={TELEGRAM_BOT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-[#38bdf8] hover:underline"
                >
                  @{TELEGRAM_BOT_USERNAME}
                </a>
                . Kamu bisa langsung <strong className="text-white">/setor</strong>, cek status, &amp; tarik saldo dari Telegram.
              </p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-[11px] font-medium text-zinc-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={notifyTelegram}
                    disabled={isUpdatingToggle}
                    onChange={(e) => handleToggleNotify(e.target.checked)}
                    className="size-3.5 rounded border-white/20 bg-zinc-900 accent-sky-500 cursor-pointer"
                  />
                  <span>Kirim notifikasi real-time</span>
                </label>
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleUnlink}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-[11px] font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50 cursor-pointer transition-colors"
                >
                  <Unlink className="size-3" />
                  <span>Putuskan</span>
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleLink} className="flex items-center gap-2">
              <input
                type="text"
                autoCapitalize="characters"
                maxLength={8}
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))
                }
                placeholder="Tempel kode 8 karakter dari /start"
                aria-label="Kode penghubung Telegram"
                className="min-w-0 flex-1 rounded-xl border border-white/12 bg-black/45 px-3 py-2 text-xs font-mono tracking-wider text-white placeholder:text-zinc-500 placeholder:tracking-normal placeholder:font-sans focus:border-sky-500/60 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!/^[A-Z0-9]{6,10}$/.test(code.trim()) || isSubmitting}
                className="shrink-0 rounded-xl bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 px-3.5 py-2 text-xs font-bold text-white shadow-sm shadow-sky-500/25 disabled:opacity-45 cursor-pointer transition-all"
              >
                {isSubmitting ? "..." : "Hubungkan"}
              </button>
            </form>
          )}
        </div>
      </div>
    );
  }

  return (
    <section className="relative overflow-hidden rounded-3xl border border-white/10 bg-[#121217]/85 p-4.5 shadow-2xl backdrop-blur-xl sm:p-5.5">
      <div className="flex items-center justify-between gap-3 pb-4 border-b border-white/10">
        <div className="flex items-center gap-2">
          <span className="flex size-7.5 shrink-0 items-center justify-center rounded-lg bg-[#229ED9]/15 text-[#229ED9] border border-[#229ED9]/30 shadow-xs">
            <Send className="size-3.5 stroke-[2.2]" />
          </span>
          <h3 className="text-sm sm:text-base font-bold text-white tracking-tight">
            Notifikasi Telegram
          </h3>
        </div>

        {!isLoading && available && linked && (
          <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-bold text-emerald-400">
            <CheckCircle2 className="size-3" />
            Terhubung
          </span>
        )}
      </div>

      <div className="pt-4">
        {isLoading ? (
          <div className="space-y-2.5">
            <Skeleton className="h-4 w-56 rounded-md" />
            <Skeleton className="h-10 w-full rounded-xl" />
          </div>
        ) : !available ? (
          <p className="text-xs text-zinc-400">Fitur notifikasi Telegram segera hadir.</p>
        ) : linked ? (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-white/10 bg-black/40 px-4 py-3.5">
              <div>
                <p className="text-xs font-semibold text-white">
                  Terhubung ke @{TELEGRAM_BOT_USERNAME}
                </p>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Sejak {linkedAt ? formatDateTime(linkedAt) : "-"}
                </p>
              </div>

              <label className="inline-flex items-center gap-2.5 text-xs font-medium text-zinc-200 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={notifyTelegram}
                  disabled={isUpdatingToggle}
                  onChange={(e) => handleToggleNotify(e.target.checked)}
                  className="size-4 rounded border-white/20 bg-zinc-900 accent-sky-500 cursor-pointer"
                />
                <span>Kirim notifikasi ke Telegram</span>
              </label>
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={isSubmitting}
                onClick={handleUnlink}
                leftIcon={<Unlink className="size-3.5" />}
                className="border border-rose-500/30 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
              >
                Putuskan
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleLink} className="space-y-3.5">
            <div className="space-y-1.5 text-xs text-zinc-300">
              <p>
                1. Buka{" "}
                <a
                  href={TELEGRAM_BOT_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#229ED9] hover:underline"
                >
                  @{TELEGRAM_BOT_USERNAME}
                  <ExternalLink className="size-3" />
                </a>{" "}
                lalu tap <b>Start</b>.
              </p>
              <p>2. Masukkan kode penghubung (8 karakter) dari bot.</p>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <input
                type="text"
                autoCapitalize="characters"
                maxLength={8}
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8))
                }
                placeholder="Contoh: A7K9M2XP"
                aria-label="Kode penghubung Telegram"
                className="flex-1 rounded-xl border border-white/15 bg-black/50 px-3.5 py-2.5 text-sm font-mono tracking-widest text-white placeholder:text-zinc-500 placeholder:tracking-normal placeholder:font-sans focus:border-sky-500/60 focus:outline-none"
              />
              <Button
                type="submit"
                size="md"
                disabled={!/^[A-Z0-9]{6,10}$/.test(code.trim()) || isSubmitting}
                className="bg-gradient-to-r from-sky-400 via-sky-500 to-blue-600 hover:from-sky-300 hover:to-blue-500 text-white font-bold rounded-xl px-5 cursor-pointer disabled:opacity-50"
              >
                {isSubmitting ? "Menghubungkan..." : "Hubungkan"}
              </Button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
