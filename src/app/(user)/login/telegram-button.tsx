"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { TELEGRAM_BOT_USERNAME } from "@/lib/telegram-bot/public";

interface TelegramButtonProps {
  isLoading?: boolean;
}

export function TelegramButton({ isLoading = false }: TelegramButtonProps) {
  const widgetContainerRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const container = widgetContainerRef.current;
    if (!container || typeof window === "undefined") return;

    container.innerHTML = "";
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.setAttribute("data-telegram-login", TELEGRAM_BOT_USERNAME);
    script.setAttribute("data-size", "large");
    script.setAttribute("data-radius", "22");
    script.setAttribute("data-userpic", "false");
    script.setAttribute("data-request-access", "write");
    script.setAttribute("data-auth-url", `${window.location.origin}/api/auth/telegram`);
    container.appendChild(script);

    return () => {
      container.innerHTML = "";
    };
  }, []);

  return (
    <div className="relative h-11 min-h-[44px] w-full flex items-center justify-center overflow-hidden rounded-full group">
      <button
        type="button"
        disabled={isLoading}
        tabIndex={-1}
        aria-hidden="true"
        className="flex h-11 w-full items-center justify-center gap-2 px-3 rounded-full border border-zinc-700 bg-white text-xs font-semibold text-zinc-900 shadow-sm transition group-hover:bg-zinc-100 group-active:scale-[0.99] disabled:opacity-70"
      >
        {isLoading ? (
          <Loader2 className="size-4 animate-spin text-zinc-700 shrink-0" />
        ) : (
          <TelegramMark />
        )}
        <span className="sm:hidden text-[13px] font-semibold">Telegram</span>
        <span className="hidden sm:inline text-[11.5px] font-semibold whitespace-nowrap">
          Lanjutkan dengan Telegram
        </span>
      </button>

      {!isLoading && (
        <div
          ref={widgetContainerRef}
          aria-label="Lanjutkan dengan Telegram"
          className="absolute inset-0 z-10 flex items-center justify-center overflow-hidden opacity-[0.015] cursor-pointer [&_iframe]:!w-full [&_iframe]:!h-11 [&_iframe]:!min-w-full [&_iframe]:!max-w-none [&_iframe]:!cursor-pointer"
        />
      )}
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
