"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";
import { TopBar } from "@/components/layout/top-bar";
import { BottomNav } from "@/components/layout/bottom-nav";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  fetchClientSession,
  subscribeClientSession,
} from "@/lib/supabase/session-bridge";
import { cn } from "@/lib/utils";
import { UserProfileProvider, useUserProfile } from "@/context/user-profile-context";

const PUBLIC_ROUTES = ["/login", "/auth/callback", "/checker", "/2fa"];

function MaintenanceBanner() {
  const { siteConfig } = useUserProfile();
  if (!siteConfig?.is_maintenance_mode) return null;

  return (
    <div className="sticky top-14 z-40 bg-gradient-to-r from-amber-600 via-rose-600 to-amber-700 text-white px-4 py-2.5 shadow-lg">
      <div className="mx-auto max-w-5xl flex items-center justify-between gap-3 text-xs sm:text-sm font-bold">
        <div className="flex items-center gap-2">
          <span className="size-2 rounded-full bg-white animate-ping" />
          <span>{siteConfig.maintenance_message || "Platform sedang dalam pemeliharaan berkala untuk peningkatan sistem."}</span>
        </div>
        <span className="text-[10px] uppercase font-mono px-2 py-0.5 rounded bg-black/40 border border-white/20 whitespace-nowrap">
          Maintenance Mode
        </span>
      </div>
    </div>
  );
}

/**
 * Wraps every route, provides route protection, and mounts the top bar
 * and floating bottom navigation for authenticated sessions.
 */
export function AppChrome({
  children,
  hideNavOn = ["/login", "/auth/callback", "/2fa"],
}: {
  children: React.ReactNode;
  hideNavOn?: string[];
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [isAuthenticated, setIsAuthenticated] = React.useState<boolean | null>(null);
  const [isTwoFaHost, setIsTwoFaHost] = React.useState(false);
  const [isCheckerHost, setIsCheckerHost] = React.useState(false);

  React.useEffect(() => {
    if (typeof window !== "undefined") {
      const host = window.location.hostname.toLowerCase();
      setIsTwoFaHost(host === "2fa.setorgmail.com");
      setIsCheckerHost(host === "checker.setorgmail.com");
    }
  }, []);

  React.useEffect(() => {
    let active = true;

    async function checkAuth() {
      try {
        if (!isSupabaseConfigured) {
          if (active) setIsAuthenticated(false);
          return;
        }
        const session = await fetchClientSession();
        if (active) {
          setIsAuthenticated(Boolean(session.authenticated && session.user));
        }
      } catch {
        if (active) setIsAuthenticated(false);
      }
    }

    checkAuth();

    const unsubscribe = subscribeClientSession((session) => {
      if (active) {
        setIsAuthenticated(Boolean(session.authenticated && session.user));
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [pathname]);

  // Route protection: redirect unauthenticated users to /login on internal routes
  // and redirect authenticated users from /login back to home dashboard
  React.useEffect(() => {
    if (isAuthenticated === false) {
      const host = typeof window !== "undefined" ? window.location.hostname.toLowerCase() : "";
      if (host === "checker.setorgmail.com" || host === "2fa.setorgmail.com") {
        return;
      }
      const isPublic = PUBLIC_ROUTES.some((r) => pathname.startsWith(r)) || pathname === "/";
      if (!isPublic) {
        router.replace("/login");
      }
    } else if (isAuthenticated === true && pathname === "/login") {
      router.replace("/");
    }
  }, [isAuthenticated, pathname, router]);

  // Hide nav on auth routes, admin 2FA vault subdomain, or homepage when not authenticated
  const isAuthScreen =
    isTwoFaHost ||
    hideNavOn.some((route) => pathname.startsWith(route)) ||
    (pathname === "/" && isAuthenticated !== true);

  const showTopBar = !isAuthScreen;
  const showBottomNav = !isAuthScreen && !isCheckerHost && !pathname.startsWith("/checker");

  return (
    <UserProfileProvider>
      {showTopBar && <TopBar />}
      <MaintenanceBanner />
      {children}
      <div
        className={cn(
          "transition-opacity duration-300",
          showBottomNav ? "opacity-100" : "pointer-events-none opacity-0",
        )}
      >
        {showBottomNav && <BottomNav />}
      </div>
    </UserProfileProvider>
  );
}
