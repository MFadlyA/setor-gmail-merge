"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Send } from "lucide-react";
import { cn } from "@/lib/utils";

function isActive(pathname: string, href: string) {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Floating bottom navigation: single centered Setor action */
export function BottomNav() {
  const pathname = usePathname();
  const [isSubdomainTool, setIsSubdomainTool] = React.useState(false);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const host = window.location.hostname.toLowerCase();
      setIsSubdomainTool(
        host === "checker.setorgmail.com" || host === "2fa.setorgmail.com"
      );
    }
  }, []);

  const setorActive = isActive(pathname, "/setor");
  const checkerActive = isActive(pathname, "/checker");

  // Tidak perlu menampilkan tombol floating Setor Gmail saat di tab Setor atau di halaman Checker
  if (setorActive || checkerActive || isSubdomainTool) {
    return null;
  }

  return (
    <nav
      aria-label="Navigasi utama"
      className="fixed inset-x-0 bottom-0 z-50 pointer-events-none flex justify-center px-4 pb-[calc(env(safe-area-inset-bottom,0px)+0.9rem)] sm:px-6 md:pb-6"
    >
      <Link
        href="/setor"
        aria-label="Setor Gmail"
        aria-current={setorActive ? "page" : undefined}
        className={cn(
          "group pointer-events-auto relative inline-flex min-w-[164px] sm:min-w-[196px] md:min-w-[232px] items-center justify-center gap-2.5 sm:gap-3 md:gap-3.5 rounded-full border bg-[#101118]/92 pl-2.5 pr-6 py-2 sm:pl-3 sm:pr-7 sm:py-2.5 md:pl-3.5 md:pr-8 md:py-3 backdrop-blur-2xl transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:scale-[1.03] active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60",
          setorActive
            ? "border-sky-400/55 shadow-[0_18px_45px_-8px_rgba(0,0,0,0.88),0_0_32px_-4px_rgba(56,189,248,0.55),inset_0_1px_0_rgba(255,255,255,0.2)]"
            : "border-white/[0.14] hover:border-sky-400/45 shadow-[0_18px_45px_-8px_rgba(0,0,0,0.85),0_0_24px_-6px_rgba(56,189,248,0.4),inset_0_1px_0_rgba(255,255,255,0.14)]",
        )}
      >
        <span
          className={cn(
            "relative flex size-10 sm:size-11 md:size-12 shrink-0 items-center justify-center rounded-full text-white transition-all duration-300",
            setorActive
              ? "bg-gradient-to-tr from-sky-300 via-cyan-400 to-blue-600 shadow-[0_0_26px_rgba(56,189,248,0.75)]"
              : "bg-gradient-to-tr from-sky-500 via-sky-400 to-blue-600 group-hover:from-sky-400 group-hover:to-blue-500 shadow-[0_0_20px_rgba(56,189,248,0.55)]",
          )}
        >
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -inset-1 rounded-full border border-sky-400/35 animate-pulse"
          />
          <Send
            className="size-[1.15rem] sm:size-5 md:size-5.5 transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-0.5 group-hover:translate-x-0.5"
            strokeWidth={2.3}
            aria-hidden="true"
          />
        </span>

        <span
          className={cn(
            "text-sm sm:text-[0.95rem] md:text-base font-extrabold tracking-tight transition-colors duration-300 whitespace-nowrap",
            setorActive ? "text-sky-300" : "text-white",
          )}
        >
          Setor Gmail
        </span>
      </Link>
    </nav>
  );
}
