"use client";

import * as React from "react";
import Script from "next/script";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { TELEGRAM_BOT_ID } from "@/lib/telegram-bot/public";

interface TelegramButtonProps {
  isLoading?: boolean;
}

interface TelegramAuthPayload {
  id: number | string;
  first_name?: string;
  last_name?: string;
  username?: string;
  photo_url?: string;
  auth_date: number | string;
  hash: string;
}

interface TelegramLoginGlobal {
  auth?: (
    options: { bot_id: string; request_access?: string; lang?: string },
    callback: (data: TelegramAuthPayload | false) => void
  ) => void;
  popups?: Record<number, { window?: Window | null }>;
}

function buildDirectTelegramOAuthUrl(): string {
  const origin = window.location.origin;
  const returnTo = `${origin}/auth/callback`;
  const params = new URLSearchParams({
    bot_id: TELEGRAM_BOT_ID,
    origin,
    request_access: "write",
    lang: "id",
    return_to: returnTo,
  });
  return `https://oauth.telegram.org/auth?${params.toString()}`;
}

export function TelegramButton({ isLoading = false }: TelegramButtonProps) {
  const [isAuthenticating, setIsAuthenticating] = React.useState(false);
  const busy = isLoading || isAuthenticating;

  const submitVerifiedTelegramAuth = async (authData: TelegramAuthPayload) => {
    setIsAuthenticating(true);
    try {
      const res = await fetch("/api/auth/telegram", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify(authData),
      });

      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        redirectUrl?: string;
        error?: string;
      } | null;

      if (!res.ok || !json?.success || !json.redirectUrl) {
        toast.error("Login Telegram Gagal", {
          description: json?.error || "Gagal memverifikasi sesi Telegram di server.",
        });
        setIsAuthenticating(false);
        return;
      }

      window.location.href = json.redirectUrl;
    } catch {
      toast.error("Login Telegram Gagal", {
        description: "Terjadi gangguan jaringan saat menghubungi server.",
      });
      setIsAuthenticating(false);
    }
  };

  const handleClick = () => {
    if (busy || typeof window === "undefined") return;

    const tgLogin = (
      window as unknown as { Telegram?: { Login?: TelegramLoginGlobal } }
    ).Telegram?.Login;

    if (tgLogin?.auth) {
      try {
        tgLogin.auth(
          {
            bot_id: TELEGRAM_BOT_ID,
            request_access: "write",
            lang: "id",
          },
          (authData) => {
            if (!authData) {
              return;
            }
            void submitVerifiedTelegramAuth(authData);
          }
        );

        // If browser blocked the popup window, fall back immediately to full-page OAuth redirect
        const popupWin = tgLogin.popups?.[Number(TELEGRAM_BOT_ID)]?.window;
        if (!popupWin) {
          setIsAuthenticating(true);
          window.location.href = buildDirectTelegramOAuthUrl();
        }
        return;
      } catch {
        // Fall through to direct full-page redirect
      }
    }

    // Fallback when telegram-widget.js is still loading or blocked by browser privacy shields
    setIsAuthenticating(true);
    window.location.href = buildDirectTelegramOAuthUrl();
  };

  return (
    <>
      <Script
        src="https://telegram.org/js/telegram-widget.js?22"
        strategy="afterInteractive"
      />
      <div className="relative h-11 min-h-[44px] w-full flex items-center justify-center">
        <button
          type="button"
          onClick={handleClick}
          disabled={busy}
          className="flex h-11 w-full items-center justify-center gap-2 px-3 rounded-full border border-zinc-700 bg-white text-xs font-semibold text-zinc-900 shadow-sm transition hover:bg-zinc-100 active:scale-[0.99] disabled:opacity-70 cursor-pointer"
        >
          {busy ? (
            <Loader2 className="size-4 animate-spin text-zinc-700 shrink-0" />
          ) : (
            <TelegramMark />
          )}
          <span className="sm:hidden text-[13px] font-semibold">
            {isAuthenticating ? "Memuat..." : "Telegram"}
          </span>
          <span className="hidden sm:inline text-[11.5px] font-semibold whitespace-nowrap">
            {isAuthenticating ? "Menghubungkan..." : "Lanjutkan dengan Telegram"}
          </span>
        </button>
      </div>
    </>
  );
}

function TelegramMark() {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-5 shrink-0"
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="12" cy="12" r="12" fill="#229ED9" />
      <path
        fill="#FFFFFF"
        d="M17.47 7.12 6.08 11.51c-.78.31-.77.75-.14.94l2.93.91 6.77-4.27c.32-.2.61-.09.37.13l-5.49 4.95-.2 2.94c.3 0 .43-.14.6-.3l1.42-1.38 2.96 2.18c.55.3.94.15 1.08-.51l1.95-9.2c.2-.8-.31-1.16-.86-.78Z"
      />
    </svg>
  );
}
