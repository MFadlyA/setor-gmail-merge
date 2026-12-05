"use client";

import { useEffect, useState } from "react";
import { useAdminAuth } from "@/context/admin-auth-context";
import { adminFetch } from "@/lib/api-client";
import Link from "next/link";
import {
  LogOut,
  ShieldCheck,
  Settings,
  ScrollText,
  KeyRound,
  ExternalLink,
} from "lucide-react";
import { usePathname } from "next/navigation";

export function Header() {
  const { profile, user, signOut } = useAdminAuth();
  const pathname = usePathname();

  const [integrations, setIntegrations] = useState<{
    supabase: { status: string; latency?: number; project?: string };
    telegram: { status: string; latency?: number; username?: string };
    cloudflare: { status: string; latency?: number; host?: string };
  }>({
    supabase: { status: "Live", latency: 25, project: "kdjoeeehyahdgwgsfyal" },
    telegram: { status: "Live", latency: 85, username: "@setorgmail_bot" },
    cloudflare: { status: "Live", latency: 5, host: "setorgmail.com" },
  });

  useEffect(() => {
    let isMounted = true;
    const fetchStatus = async () => {
      try {
        const res = await adminFetch("/api/admin/integrations-status");
        const data = await res.json();
        if (data?.success && data?.integrations && isMounted) {
          setIntegrations(data.integrations);
        }
      } catch (e) {
        console.error("Failed to check integrations status", e);
      }
    };
    fetchStatus();
    const interval = setInterval(fetchStatus, 30000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, []);

  return (
    <header className="sticky top-0 z-30 w-full max-w-full overflow-x-hidden bg-zinc-950/90 backdrop-blur-md border-b border-zinc-800/80">
      <div className="flex flex-wrap items-center justify-between min-h-14 sm:h-16 px-3 sm:px-6 py-2 sm:py-0 gap-2 sm:gap-4 max-w-[1600px] mx-auto w-full">
        {/* Left side: Brand Logo */}
        <Link
          href="/admin"
          className="flex items-center gap-2 sm:gap-2.5 font-bold text-zinc-100 group min-w-0"
        >
          <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-xl bg-gradient-to-tr from-emerald-600 to-teal-500 flex items-center justify-center text-white shadow-md shadow-emerald-950/40 shrink-0">
            <ShieldCheck className="w-4 h-4 sm:w-5 sm:h-5" />
          </div>
          <div className="flex flex-col min-w-0">
            <span className="text-xs sm:text-sm font-semibold tracking-tight text-white flex items-center gap-1.5 truncate">
              <span className="truncate">
                Setor Gmail<span className="hidden sm:inline"> by Winter</span>
              </span>
              <span className="text-[9px] sm:text-[10px] uppercase font-bold tracking-widest bg-emerald-500/10 text-emerald-400 px-1.5 py-0.5 rounded border border-emerald-500/20 shrink-0">
                Admin
              </span>
            </span>
            <span className="text-[10px] text-zinc-400 hidden sm:block">setorgmail.com</span>
          </div>
        </Link>

        {/* Right side: Integrations & Profile */}
        <div className="flex items-center gap-1.5 sm:gap-3 ml-auto max-w-full">
          {/* Compact Mobile Status Pill (<640px) */}
          <div
            className="flex sm:hidden items-center gap-1.5 px-2 py-1 rounded-lg bg-zinc-900/70 border border-zinc-800/80 text-[10px]"
            title={`CF: ${integrations.cloudflare.status} | DB: ${integrations.supabase.status} | TG: ${integrations.telegram.status}`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                integrations.cloudflare.status === "Live" ? "bg-emerald-500" : "bg-rose-500"
              }`}
            />
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                integrations.supabase.status === "Live" ? "bg-emerald-500" : "bg-rose-500"
              }`}
            />
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                integrations.telegram.status === "Live" ? "bg-emerald-500" : "bg-rose-500"
              }`}
            />
          </div>

          {/* Status Integrasi & CMS (urutan: cloudflare -> supabase -> bot -> cms) */}
          <div className="flex items-center gap-1 sm:gap-2">
            {/* 1. Cloudflare Edge */}
            <div
              className="hidden sm:flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg bg-zinc-900/60 border border-zinc-800/80 hover:border-zinc-700 transition-colors text-[11px] shrink-0"
              title={`Cloudflare Edge: ${integrations.cloudflare.status} (${integrations.cloudflare.latency || 0}ms)`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  integrations.cloudflare.status === "Live"
                    ? "bg-emerald-500 animate-pulse"
                    : "bg-rose-500"
                }`}
              />
              <span className="font-medium text-zinc-200 hidden md:inline">Cloudflare Edge</span>
              <span className="font-medium text-zinc-200 md:hidden text-[10px]">CF</span>
              <span className="text-[10px] text-zinc-500 font-mono hidden xl:inline">
                {integrations.cloudflare.latency ? `${integrations.cloudflare.latency}ms` : ""}
              </span>
              <span
                className={`text-[9px] font-semibold px-1 py-0.2 rounded border font-mono hidden lg:inline-block ${
                  integrations.cloudflare.status === "Live"
                    ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                    : "text-rose-400 bg-rose-500/10 border-rose-500/20"
                }`}
              >
                {integrations.cloudflare.status}
              </span>
            </div>

            {/* 2. Supabase DB */}
            <div
              className="hidden sm:flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg bg-zinc-900/60 border border-zinc-800/80 hover:border-zinc-700 transition-colors text-[11px] shrink-0"
              title={`Supabase DB: ${integrations.supabase.status} (${integrations.supabase.latency || 0}ms)`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  integrations.supabase.status === "Live"
                    ? "bg-emerald-500 animate-pulse"
                    : "bg-rose-500"
                }`}
              />
              <span className="font-medium text-zinc-200 hidden md:inline">Supabase DB</span>
              <span className="font-medium text-zinc-200 md:hidden text-[10px]">DB</span>
              <span className="text-[10px] text-zinc-500 font-mono hidden xl:inline">
                {integrations.supabase.latency ? `${integrations.supabase.latency}ms` : ""}
              </span>
              <span
                className={`text-[9px] font-semibold px-1 py-0.2 rounded border font-mono hidden lg:inline-block ${
                  integrations.supabase.status === "Live"
                    ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                    : "text-rose-400 bg-rose-500/10 border-rose-500/20"
                }`}
              >
                {integrations.supabase.status}
              </span>
            </div>

            {/* 3. Bot Telegram */}
            <div
              className="hidden sm:flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg bg-zinc-900/60 border border-zinc-800/80 hover:border-zinc-700 transition-colors text-[11px] shrink-0"
              title={`Bot Telegram: ${integrations.telegram.status} (${integrations.telegram.latency || 0}ms)`}
            >
              <span
                className={`w-2 h-2 rounded-full shrink-0 ${
                  integrations.telegram.status === "Live"
                    ? "bg-emerald-500 animate-pulse"
                    : "bg-rose-500"
                }`}
              />
              <span className="font-medium text-zinc-200 hidden md:inline">Bot Telegram</span>
              <span className="font-medium text-zinc-200 md:hidden text-[10px]">TG</span>
              <span className="text-[10px] text-zinc-500 font-mono hidden xl:inline">
                {integrations.telegram.latency ? `${integrations.telegram.latency}ms` : ""}
              </span>
              <span
                className={`text-[9px] font-semibold px-1 py-0.2 rounded border font-mono hidden lg:inline-block ${
                  integrations.telegram.status === "Live"
                    ? "text-emerald-400 bg-emerald-500/10 border-emerald-500/20"
                    : "text-rose-400 bg-rose-500/10 border-rose-500/20"
                }`}
              >
                {integrations.telegram.status}
              </span>
            </div>

            {/* 4. Winter 2FA Vault (2fa.setorgmail.com) */}
            <a
              href="https://2fa.setorgmail.com"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-[10px] sm:text-[11px] font-semibold transition-all shrink-0 bg-indigo-500/15 border border-indigo-500/35 text-indigo-300 hover:bg-indigo-500/25 hover:text-white"
              title="Buka Winter 2FA Vault (2fa.setorgmail.com)"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>2FA</span>
              <ExternalLink className="w-3 h-3 hidden sm:inline opacity-75" />
            </a>

            {/* 5. (Logo) Audit Log */}
            <Link
              href="/admin/audit-logs"
              className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-[10px] sm:text-[11px] font-semibold transition-all shrink-0 ${
                pathname === "/admin/audit-logs"
                  ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shadow-xs font-bold"
                  : "bg-zinc-900/60 border border-zinc-800/80 text-zinc-300 hover:text-emerald-300 hover:border-zinc-700 hover:bg-zinc-800/40"
              }`}
              title="Audit Logs"
            >
              <ScrollText className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Audit Log</span>
            </Link>

            {/* 5. (Logo) CMS */}
            <Link
              href="/admin/cms"
              className={`flex items-center gap-1 sm:gap-1.5 px-2 sm:px-2.5 py-1 rounded-lg text-[10px] sm:text-[11px] font-semibold transition-all shrink-0 ${
                pathname === "/admin/cms"
                  ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 shadow-xs font-bold"
                  : "bg-zinc-900/60 border border-zinc-800/80 text-zinc-300 hover:text-emerald-300 hover:border-zinc-700 hover:bg-zinc-800/40"
              }`}
              title="CMS"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>CMS</span>
            </Link>
          </div>

          {/* Profile Pill & Logout (Nama & Email di sebelah kiri tombol logout) */}
          <div className="flex items-center gap-1.5 sm:gap-2 pl-1.5 sm:pl-2 border-l border-zinc-800 shrink-0">
            <div className="flex items-center gap-2">
              {profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture ? (
                <img
                  src={profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture}
                  alt={profile?.name || "Admin"}
                  className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover border border-zinc-700 shrink-0 shadow-sm"
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = "none";
                    const fallback = (e.target as HTMLElement).nextElementSibling;
                    if (fallback) (fallback as HTMLElement).style.display = "flex";
                  }}
                />
              ) : null}
              <div
                className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-gradient-to-tr from-emerald-600 to-teal-500 text-white items-center justify-center font-bold text-xs shadow-sm shrink-0 ${
                  profile?.avatar_url || user?.user_metadata?.avatar_url || user?.user_metadata?.picture ? "hidden" : "flex"
                }`}
              >
                {(profile?.name || user?.email || "A").charAt(0).toUpperCase()}
              </div>
              <div className="hidden lg:flex flex-col text-left max-w-[120px] sm:max-w-[200px]">
                <span className="text-xs font-semibold text-zinc-200 leading-tight truncate">
                  {profile?.name || "Admin"}
                </span>
                <span className="text-[10px] text-zinc-400 leading-tight truncate">
                  {user?.email || profile?.email || "admin@setorgmail.com"}
                </span>
              </div>
            </div>

            <button
              onClick={() => signOut()}
              title="Keluar dari sesi admin"
              className="p-1.5 text-zinc-400 hover:text-rose-400 hover:bg-zinc-900 rounded-lg transition-colors shrink-0"
              aria-label="Logout"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </header>
  );
}
