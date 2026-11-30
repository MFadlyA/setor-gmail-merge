"use client";

import * as React from "react";
import { captureSentryException } from "@/lib/security/sentry-lite";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  React.useEffect(() => {
    const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;
    if (!dsn) return;
    void captureSentryException(error, {
      dsn,
      tags: { boundary: "global-error" },
      extra: error.digest ? { digest: error.digest } : undefined,
    });
  }, [error]);

  return (
    <html lang="id">
      <body className="min-h-screen bg-[#070b14] text-zinc-100 flex items-center justify-center p-6 font-sans">
        <div className="max-w-md w-full rounded-2xl border border-white/10 bg-[#0d1424] p-6 text-center space-y-4 shadow-2xl">
          <h2 className="text-lg font-extrabold text-white">Terjadi Gangguan Sistem</h2>
          <p className="text-sm text-zinc-400">
            Maaf, terjadi kesalahan tak terduga saat memuat halaman ini. Silakan muat ulang halaman.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            className="inline-flex items-center justify-center rounded-xl bg-sky-500 px-4 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400 transition cursor-pointer"
          >
            Coba Muat Ulang
          </button>
        </div>
      </body>
    </html>
  );
}
