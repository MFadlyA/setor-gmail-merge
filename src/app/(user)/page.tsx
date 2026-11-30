"use client";

import * as React from "react";
import { DashboardView } from "./dashboard-view";
import { LandingView } from "./landing-view";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  checkIsAdminSession,
  fetchClientSession,
  subscribeClientSession,
} from "@/lib/supabase/session-bridge";
import { safeDecodeParam } from "@/lib/security";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";

export default function HomePage() {
  const [isAuthenticated, setIsAuthenticated] = React.useState<boolean>(false);
  const [isRestoringSession, setIsRestoringSession] = React.useState<boolean>(true);

  React.useEffect(() => {
    let isSubscribed = true;

    if (typeof window !== "undefined") {
      const searchParams = new URLSearchParams(window.location.search);
      const rawHash = window.location.hash.startsWith("#")
        ? window.location.hash.slice(1)
        : window.location.hash;
      const hashParams = new URLSearchParams(rawHash);
      const err =
        hashParams.get("error_description") ||
        searchParams.get("error_description") ||
        hashParams.get("error") ||
        searchParams.get("error");
      if (err) {
        toast.error("Gagal Login", {
          description: safeDecodeParam(err, 160) || "Sesi autentikasi gagal atau kedaluwarsa.",
        });
        try {
          window.history.replaceState(null, "", window.location.pathname);
        } catch {}
      }
    }

    async function checkAuth() {
      try {
        if (!isSupabaseConfigured) {
          if (isSubscribed) {
            setIsAuthenticated(false);
            setIsRestoringSession(false);
          }
          return;
        }

        const session = await fetchClientSession();
        if (session.authenticated && session.user) {
          const { isAdmin } = await checkIsAdminSession();
          if (isAdmin) {
            window.location.href = "/admin";
            return;
          }
          if (isSubscribed) {
            setIsAuthenticated(true);
            setIsRestoringSession(false);
          }
          return;
        }

        if (isSubscribed) {
          setIsAuthenticated(false);
          setIsRestoringSession(false);
        }
      } catch {
        if (isSubscribed) {
          setIsAuthenticated(false);
          setIsRestoringSession(false);
        }
      }
    }

    checkAuth();

    const unsubscribe = subscribeClientSession(async (session) => {
      if (session.authenticated && session.user) {
        const { isAdmin } = await checkIsAdminSession();
        if (isAdmin) {
          window.location.href = "/admin";
          return;
        }
        if (isSubscribed) {
          setIsAuthenticated(true);
          setIsRestoringSession(false);
        }
      } else if (isSubscribed) {
        setIsAuthenticated(false);
        setIsRestoringSession(false);
      }
    });

    return () => {
      isSubscribed = false;
      unsubscribe();
    };
  }, []);

  if (isRestoringSession && !isAuthenticated) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-[#07080d]">
        <div className="relative flex size-14 items-center justify-center rounded-2xl border border-sky-500/30 bg-sky-500/10 shadow-[0_0_30px_rgba(56,189,248,0.25)]">
          <Loader2 className="size-7 animate-spin text-sky-400" />
        </div>
        <p className="text-xs font-semibold tracking-wider text-zinc-400 uppercase animate-pulse">
          Memuat Sesi Aman...
        </p>
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <LandingView
        onAuthSuccess={async () => {
          const session = await fetchClientSession(true);
          if (session.authenticated && session.user) {
            const { isAdmin } = await checkIsAdminSession();
            if (isAdmin) {
              window.location.href = "/admin";
              return;
            }
          }
          setIsAuthenticated(true);
        }}
      />
    );
  }

  return <DashboardView />;
}
