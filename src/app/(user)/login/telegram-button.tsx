"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { TELEGRAM_BOT_ID } from "@/lib/telegram-bot/public";

interface TelegramButtonProps {
  isLoading?: boolean;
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
  const [isRedirecting, setIsRedirecting] = React.useState(false);
  const busy = isLoading || isRedirecting;

  const handleClick = () => {
    if (busy || typeof window === "undefined") return;
    setIsRedirecting(true);
    // Same-tab OAuth redirect (mirrors Google OAuth flow; works inside Arc Peek, mobile WebViews, and popup blockers)
    window.location.href = buildDirectTelegramOAuthUrl();
  };

  return (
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
          {isRedirecting ? "Memuat..." : "Telegram"}
        </span>
        <span className="hidden sm:inline text-[11.5px] font-semibold whitespace-nowrap">
          {isRedirecting ? "Menghubungkan..." : "Lanjutkan dengan Telegram"}
        </span>
      </button>
    </div>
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
