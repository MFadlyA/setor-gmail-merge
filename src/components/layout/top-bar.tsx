"use client";

import * as React from "react";
import Link from "next/link";
import Image from "next/image";
import { FileText, LogOut } from "lucide-react";
import { toast } from "sonner";
import { useUserProfile } from "@/context/user-profile-context";
import { clearClientSessionState } from "@/lib/supabase/session-bridge";
import { clearSharedTotpAccounts } from "@/lib/totp-shared";

export function TopBar() {
  const { tickets } = useUserProfile();
  const [isLoggingOut, setIsLoggingOut] = React.useState(false);
  const [isCheckerHost, setIsCheckerHost] = React.useState(false);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      setIsCheckerHost(window.location.hostname.toLowerCase() === "checker.setorgmail.com");
    }
  }, []);

  const adminReplyCount = React.useMemo(() => {
    let count = 0;
    for (const t of tickets || []) {
      const replies = Array.isArray(t.replies) ? t.replies : [];
      if (replies.some((r) => r.from === "admin")) count += 1;
    }
    return count;
  }, [tickets]);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "X-Requested-With": "XMLHttpRequest",
        },
      }).catch(() => {});
    } catch {}
    clearClientSessionState();
    try {
      localStorage.removeItem("setorgmail_cached_profile_v1");
      localStorage.removeItem("setorgmail_cached_stats_v1");
      localStorage.removeItem("setorgmail_cached_wallet_v1");
      localStorage.removeItem("setorgmail_cached_ewallets_v1");
      localStorage.removeItem("setorgmail_cached_deposits_v1");
      localStorage.removeItem("setorgmail_cached_withdrawals_v1");
      localStorage.removeItem("setorgmail_cached_transactions_v1");
      localStorage.removeItem("setorgmail_cached_tickets_v1");
      clearSharedTotpAccounts();
      localStorage.removeItem("user_profile_avatar");
    } catch {}
    toast.success("Berhasil keluar akun", {
      description: "Sesi kamu telah diakhiri.",
    });
    window.location.href = "/login";
  };

  return (
    <header className="sticky top-0 z-40 w-full border-b border-white/[0.08] bg-[#07080d]/85 backdrop-blur-xl shadow-[0_8px_32px_-12px_rgba(0,0,0,0.75)]">
      {/* Subtle top aurora accent line */}
      <div
        aria-hidden="true"
        className="pointer-events-none h-[1px] w-full bg-gradient-to-r from-transparent via-sky-400/50 to-transparent"
      />

      <div className="mx-auto flex h-14 w-full max-w-md items-center justify-between gap-2 px-4 sm:max-w-lg sm:px-6 md:max-w-4xl md:px-8 lg:max-w-5xl xl:px-10">
        {/* Left: Brand name & logo */}
        {isCheckerHost ? (
          <a
            href="https://www.setorgmail.com/"
            className="group flex min-w-0 items-center gap-2 sm:gap-2.5 transition-transform active:scale-98"
          >
            {/* Glowing Brand Emblem */}
            <div className="relative flex shrink-0 items-center justify-center">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full bg-sky-400/25 blur-md transition-opacity duration-300 group-hover:opacity-100 opacity-70"
              />
              <Image
                src="/logo_removebg.png"
                alt="Setor Gmail Winter Logo"
                width={36}
                height={36}
                priority
                className="relative h-7.5 sm:h-8 w-auto object-contain transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3"
              />
            </div>

            {/* Brand Name */}
            <div className="flex items-baseline gap-1 sm:gap-1.5 text-[0.88rem] sm:text-[1.05rem] tracking-tight truncate">
              <span className="font-black text-white tracking-tight">
                SETOR GMAIL
              </span>
              <span className="hidden xs:inline sm:inline text-[0.7rem] sm:text-xs font-semibold text-zinc-400 lowercase">
                by
              </span>
              <span className="hidden xs:inline sm:inline font-black tracking-tight bg-gradient-to-r from-sky-300 via-cyan-300 to-blue-500 bg-clip-text text-transparent drop-shadow-[0_0_12px_rgba(56,189,248,0.35)]">
                Winter
              </span>
            </div>
          </a>
        ) : (
          <Link
            href="/"
            className="group flex min-w-0 items-center gap-2 sm:gap-2.5 transition-transform active:scale-98"
          >
            {/* Glowing Brand Emblem */}
            <div className="relative flex shrink-0 items-center justify-center">
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full bg-sky-400/25 blur-md transition-opacity duration-300 group-hover:opacity-100 opacity-70"
              />
              <Image
                src="/logo_removebg.png"
                alt="Setor Gmail Winter Logo"
                width={36}
                height={36}
                priority
                className="relative h-7.5 sm:h-8 w-auto object-contain transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3"
              />
            </div>

            {/* Brand Name */}
            <div className="flex items-baseline gap-1 sm:gap-1.5 text-[0.88rem] sm:text-[1.05rem] tracking-tight truncate">
              <span className="font-black text-white tracking-tight">
                SETOR GMAIL
              </span>
              <span className="hidden xs:inline sm:inline text-[0.7rem] sm:text-xs font-semibold text-zinc-400 lowercase">
                by
              </span>
              <span className="hidden xs:inline sm:inline font-black tracking-tight bg-gradient-to-r from-sky-300 via-cyan-300 to-blue-500 bg-clip-text text-transparent drop-shadow-[0_0_12px_rgba(56,189,248,0.35)]">
                Winter
              </span>
            </div>
          </Link>
        )}

        {/* Right actions: Laporan + Keluar Akun (disembunyikan di standalone checker.setorgmail.com) */}
        {!isCheckerHost && (
          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <Link
              href="/laporan"
              className="btn-shimmer inline-flex items-center gap-1.5 sm:gap-2 rounded-full border border-white/15 bg-gradient-to-b from-white/[0.09] to-white/[0.03] px-2.5 sm:px-3.5 py-1.5 text-[0.72rem] sm:text-[0.75rem] font-bold text-zinc-100 shadow-sm transition-all hover:border-sky-400/45 hover:text-white active:scale-95 whitespace-nowrap"
            >
              <span className="relative flex size-4.5 items-center justify-center rounded-full border border-sky-400/40 bg-sky-500/15 text-sky-400">
                <FileText className="size-2.5" />
                {adminReplyCount > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-emerald-400 animate-pulse" />
                )}
              </span>
              <span>Laporan</span>
            </Link>

            <button
              type="button"
              disabled={isLoggingOut}
              onClick={() => void handleLogout()}
              title="Keluar Akun"
              aria-label="Keluar Akun"
              className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 sm:px-3 py-1.5 text-[0.72rem] sm:text-[0.75rem] font-bold text-rose-400 shadow-2xs transition-all hover:bg-rose-500/20 hover:text-rose-300 active:scale-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
            >
              <LogOut className="size-3.5 shrink-0" />
              <span className="hidden sm:inline">Keluar Akun</span>
              <span className="sm:hidden">Keluar</span>
            </button>
          </div>
        )}
      </div>
    </header>
  );
}
