"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { safeDecodeParam } from "@/lib/security";
import {
  checkIsAdminSession,
  fetchClientSession,
  scrubLegacyAuthStorage,
} from "@/lib/supabase/session-bridge";
import { Loader2, ShieldCheck } from "lucide-react";

function CallbackHandler() {
  const router = useRouter();
  const [errorMessage, setErrorMessage] = React.useState<string | null>(null);
  const [statusText, setStatusText] = React.useState<string>(
    "Menyinkronkan sesi masuk..."
  );
  const [isAdminDetected, setIsAdminDetected] = React.useState(false);

  React.useEffect(() => {
    let resolved = false;

    const resolveAndRedirect = async () => {
      if (resolved) return;
      resolved = true;

      scrubLegacyAuthStorage();

      const session = await fetchClientSession(true);
      if (!session.authenticated || !session.user) {
        window.location.href = "/login?error=unauthorized";
        return;
      }

      const { isAdmin } = await checkIsAdminSession();
      if (isAdmin) {
        setIsAdminDetected(true);
        setStatusText("Akun Administrator terverifikasi! Mengarahkan ke Dashboard Admin...");
        window.location.href = "/admin";
        return;
      }

      setStatusText("Masuk berhasil! Mengarahkan ke beranda...");
      window.location.href = "/";
    };

    async function handleAuth() {
      try {
        const searchParams = new URLSearchParams(window.location.search);
        const rawHash = window.location.hash.startsWith("#")
          ? window.location.hash.substring(1)
          : window.location.hash;
        const hashParams = new URLSearchParams(rawHash);

        const error = hashParams.get("error") || searchParams.get("error");
        const errorDescription =
          hashParams.get("error_description") ||
          searchParams.get("error_description");

        if (error || errorDescription) {
          console.error("[OAuth Error]", error, errorDescription);
          setErrorMessage(
            safeDecodeParam(errorDescription || error, 180) ||
              "Otentikasi gagal."
          );
          try {
            window.history.replaceState(null, "", window.location.pathname);
          } catch {}
          setTimeout(() => {
            window.location.href = "/login";
          }, 3500);
          return;
        }

        // 0. Direct Telegram OAuth redirect (#tgAuthResult=<base64url>) -> bind HttpOnly cookie server-side
        const tgResultMatch = window.location.href.match(/[#?&]tgAuthResult=([A-Za-z0-9\-_=]+)/);
        const rawTgResult =
          tgResultMatch?.[1] || hashParams.get("tgAuthResult") || searchParams.get("tgAuthResult");
        if (rawTgResult) {
          try {
            window.history.replaceState(null, "", window.location.pathname);
          } catch {}
          setStatusText("Memverifikasi akun Telegram...");
          let b64 = rawTgResult.replace(/-/g, "+").replace(/_/g, "/");
          const pad = b64.length % 4;
          if (pad > 1) {
            b64 += "=".repeat(4 - pad);
          }
          const tgPayload = JSON.parse(window.atob(b64));
          const tgRes = await fetch("/api/auth/telegram", {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "X-Requested-With": "XMLHttpRequest",
            },
            body: JSON.stringify(tgPayload),
          });
          const tgJson = await tgRes.json().catch(() => null);
          if (!tgRes.ok || !tgJson?.success) {
            setErrorMessage(
              tgJson?.error || "Verifikasi otentikasi Telegram gagal. Silakan coba lagi."
            );
            setTimeout(() => {
              window.location.href = "/login";
            }, 3500);
            return;
          }
          await resolveAndRedirect();
          return;
        }

        // 1. Legacy recovery hash from Supabase resetPasswordForEmail (#access_token=...):
        // scrub hash immediately and bind strictly to HttpOnly cookies server-side
        const accessToken = hashParams.get("access_token");
        const refreshToken = hashParams.get("refresh_token");
        if (accessToken) {
          try {
            window.history.replaceState(null, "", window.location.pathname + window.location.search);
          } catch {}
          const syncRes = await fetch("/api/auth/session", {
            method: "POST",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "X-Requested-With": "XMLHttpRequest",
            },
            body: JSON.stringify({
              action: "sync_tokens",
              accessToken,
              refreshToken: refreshToken || undefined,
            }),
          });
          if (!syncRes.ok) {
            setErrorMessage("Tautan pemulihan tidak valid atau telah kedaluwarsa.");
            setTimeout(() => {
              window.location.href = "/login";
            }, 3500);
            return;
          }
          await resolveAndRedirect();
          return;
        }

        // 2. Standard HttpOnly cookie callback (Google OAuth / Telegram Widget redirect)
        await resolveAndRedirect();
      } catch (err: any) {
        console.error("[Callback Exception]", err);
        setErrorMessage(
          err?.message || "Terjadi kesalahan saat memproses login."
        );
        setTimeout(() => {
          window.location.href = "/login";
        }, 3500);
      }
    }

    handleAuth();
  }, [router]);

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center p-4 text-center bg-[#07080d] text-white">
      <div
        className={`flex size-14 items-center justify-center rounded-2xl shadow-lg transition-colors ${
          isAdminDetected
            ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/20"
            : "bg-sky-500/10 text-sky-400 border border-sky-500/20"
        }`}
      >
        {isAdminDetected ? (
          <ShieldCheck className="size-8 animate-pulse text-emerald-400" />
        ) : (
          <Loader2 className="size-7 animate-spin" />
        )}
      </div>

      <p className="mt-4 text-base font-semibold text-zinc-100">
        {statusText}
      </p>

      {errorMessage ? (
        <div className="mt-3 rounded-lg bg-rose-950/40 border border-rose-500/30 p-3 max-w-sm">
          <p className="text-xs font-semibold text-rose-300">
            {errorMessage}
          </p>
          <p className="text-[11px] text-rose-400 mt-1">
            Mengalihkan kembali ke halaman utama...
          </p>
        </div>
      ) : (
        <p className="mt-1 text-xs text-zinc-400">
          Mohon tunggu sebentar, sesi login Anda sedang disinkronkan...
        </p>
      )}
    </div>
  );
}

export default function AuthCallbackPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[#07080d]">
          <Loader2 className="size-7 animate-spin text-sky-400" />
        </div>
      }
    >
      <CallbackHandler />
    </React.Suspense>
  );
}
