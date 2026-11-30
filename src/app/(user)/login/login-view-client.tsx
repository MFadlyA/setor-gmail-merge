"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { LandingView } from "@/app/(user)/landing-view";
import { isSupabaseConfigured } from "@/lib/supabase";
import {
  checkIsAdminSession,
  fetchClientSession,
} from "@/lib/supabase/session-bridge";
import { Loader2 } from "lucide-react";

async function getPostAuthDestination(): Promise<string> {
  const { isAdmin } = await checkIsAdminSession();
  return isAdmin ? "/admin" : "/";
}

export function LoginViewClient() {
  const router = useRouter();
  const [checking, setChecking] = React.useState(true);

  React.useEffect(() => {
    let isMounted = true;

    async function verifyExistingAuth() {
      try {
        if (isSupabaseConfigured) {
          const session = await fetchClientSession();
          if (session.authenticated && session.user) {
            const dest = await getPostAuthDestination();
            window.location.href = dest;
            return;
          }
        }
      } catch (err) {
        console.warn("Auth check error in login page:", err);
      } finally {
        if (isMounted) setChecking(false);
      }
    }

    verifyExistingAuth();

    return () => {
      isMounted = false;
    };
  }, [router]);

  if (checking) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#09090b]">
        <Loader2 className="size-8 animate-spin text-sky-400" />
      </div>
    );
  }

  return (
    <LandingView
      defaultModalMode="login"
      onAuthSuccess={async () => {
        try {
          const session = await fetchClientSession(true);
          if (session.authenticated && session.user) {
            const dest = await getPostAuthDestination();
            window.location.href = dest;
            return;
          }
        } catch {}
        window.location.href = "/";
      }}
    />
  );
}
