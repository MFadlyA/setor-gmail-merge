"use client";

import { useEffect, useState, Suspense } from "react";
import { useRouter } from "next/navigation";
import { safeDecodeParam } from "@/lib/security";
import {
  checkIsAdminSession,
  clearClientSessionState,
  fetchClientSession,
} from "@/lib/supabase/session-bridge";
import { Loader2, ShieldCheck, AlertCircle } from "lucide-react";

export const dynamic = "force-dynamic";

function AuthCallbackContent() {
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    let isMounted = true;

    const processAuth = async () => {
      try {
        const urlParams = new URLSearchParams(window.location.search);
        const hashParams = new URLSearchParams(window.location.hash.replace(/^#/, ""));
        const oauthError =
          urlParams.get("error_description") ||
          urlParams.get("error") ||
          hashParams.get("error_description") ||
          hashParams.get("error");

        if (oauthError) {
          setErrorMsg(safeDecodeParam(oauthError, 180) || "Otentikasi gagal.");
          try {
            window.history.replaceState(null, "", window.location.pathname);
          } catch {}
          return;
        }

        if (window.location.hash) {
          try {
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
          } catch {}
        }

        // Verify HttpOnly session cookie server-side
        const session = await fetchClientSession(true);
        if (!session.authenticated || !session.user) {
          if (isMounted) {
            router.push("/login?error=unauthorized");
          }
          return;
        }

        const { isAdmin } = await checkIsAdminSession();
        if (isAdmin) {
          const next = urlParams.get("next");
          const isSafeAdminPath =
            Boolean(next) &&
            next!.startsWith("/admin") &&
            !next!.startsWith("//") &&
            !next!.includes("\\");
          window.location.href = isSafeAdminPath ? next! : "/admin";
        } else {
          await fetch("/api/auth/logout", {
            method: "POST",
            credentials: "same-origin",
            headers: { "X-Requested-With": "XMLHttpRequest" },
          }).catch(() => {});
          clearClientSessionState();
          window.location.href = "/login?error=not_admin";
        }
      } catch (err: any) {
        console.error("Auth callback exception:", err);
        if (isMounted) {
          setErrorMsg(err?.message || "Gagal memproses autentikasi");
        }
      }
    };

    processAuth();

    return () => {
      isMounted = false;
    };
  }, [router]);

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center p-6 text-zinc-100">
      <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center shadow-2xl relative overflow-hidden">
        <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 mx-auto flex items-center justify-center mb-5 shadow-lg shadow-emerald-950/40">
          <ShieldCheck className="w-7 h-7" />
        </div>

        {errorMsg ? (
          <div className="space-y-3">
            <div className="flex items-center justify-center gap-2 text-rose-400">
              <AlertCircle className="w-5 h-5" />
              <h2 className="font-semibold text-base">Otentikasi Gagal</h2>
            </div>
            <p className="text-xs text-zinc-400">{errorMsg}</p>
            <button
              onClick={() => router.push("/login")}
              className="mt-3 px-4 py-2 bg-zinc-800 hover:bg-zinc-700 text-xs font-medium rounded-lg text-white transition-colors"
            >
              Kembali ke Login
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-center gap-2">
              <Loader2 className="w-5 h-5 text-emerald-400 animate-spin" />
              <h2 className="font-semibold text-base">Memverifikasi Hak Akses Admin</h2>
            </div>
            <p className="text-xs text-zinc-400">
              Menghubungkan akun Google Anda dengan database Supabase...
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-zinc-950 flex items-center justify-center text-zinc-400 text-sm">
          Menghubungkan sesi...
        </div>
      }
    >
      <AuthCallbackContent />
    </Suspense>
  );
}
