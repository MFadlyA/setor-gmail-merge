"use client";

import * as React from "react";
import { ArrowLeft, Send, Shield } from "lucide-react";
import { PageShell, Reveal } from "@/components/layout/page-shell";
import { TotpGeneratorCard } from "@/components/user/totp-generator-card";
import {
  getSharedGeneratedGmails,
  getSharedTotpAccounts,
  saveSharedTotpAccounts,
} from "@/lib/totp-shared";
import type { TotpAccount } from "@/lib/totp";

/**
 * Standalone Winter 2FA page, served at 2fa.setorgmail.com (root rewrites
 * to /2fa in src/proxy.ts, mirroring the checker subdomain).
 *
 * Accounts and generated emails are read from the cross-subdomain shared
 * store (localStorage + `.setorgmail.com` cookie, see src/lib/totp-shared.ts)
 * so anything filled in here is visible on www.setorgmail.com/setor when
 * the user goes back to submit a deposit — and vice versa.
 */
export function TwoFaView() {
  const [totpAccounts, setTotpAccounts] = React.useState<TotpAccount[]>([]);
  const [candidateEmails, setCandidateEmails] = React.useState<string[]>([]);
  const [isMounted, setIsMounted] = React.useState(false);

  const reloadShared = React.useCallback(() => {
    setTotpAccounts(getSharedTotpAccounts());
    setCandidateEmails(getSharedGeneratedGmails());
  }, []);

  React.useEffect(() => {
    setIsMounted(true);
    reloadShared();
    // Re-read when the user comes back from the main site (or another tab):
    // localStorage events do not fire across subdomains, focus does.
    window.addEventListener("focus", reloadShared);
    document.addEventListener("visibilitychange", reloadShared);
    window.addEventListener("storage", reloadShared);
    return () => {
      window.removeEventListener("focus", reloadShared);
      document.removeEventListener("visibilitychange", reloadShared);
      window.removeEventListener("storage", reloadShared);
    };
  }, [reloadShared]);

  const handleAddTotpAccount = (newAcc: TotpAccount) => {
    setTotpAccounts((prev) => {
      const next = [
        ...prev.filter((a) => a.email.toLowerCase() !== newAcc.email.toLowerCase()),
        newAcc,
      ];
      saveSharedTotpAccounts(next);
      return next;
    });
  };

  const handleRemoveTotpAccount = (email: string) => {
    setTotpAccounts((prev) => {
      const next = prev.filter((a) => a.email.toLowerCase() !== email.toLowerCase());
      saveSharedTotpAccounts(next);
      return next;
    });
  };

  // Fresh flow when there are generated emails to pick from, otherwise
  // manual entry (old mode with no candidates shows the email input).
  const mode: "fresh" | "old" = candidateEmails.length > 0 ? "fresh" : "old";

  return (
    <PageShell>
      <div className="space-y-4 pt-2 sm:pt-4">
        <Reveal delay={20}>
          <div className="rounded-3xl border border-white/10 bg-[#121217]/85 backdrop-blur-xl p-4 sm:p-5 shadow-2xl">
            <div className="flex items-center gap-2.5">
              <span className="flex size-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-md shadow-indigo-500/30">
                <Shield className="size-4" />
              </span>
              <div className="min-w-0">
                <h1 className="text-base sm:text-lg font-extrabold text-white tracking-tight leading-tight">
                  Winter 2FA - TOTP
                </h1>
                <p className="text-[11px] text-zinc-400 mt-0.5">
                  2fa.setorgmail.com · Isi Secret Key 2FA, lalu kembali ke halaman Setor untuk mengirim setoran.
                </p>
              </div>
            </div>

            <p className="mt-3 text-xs text-zinc-400 leading-relaxed">
              Pilih email hasil generate (atau ketik email manual jika belum ada),
              lalu masukkan Secret Key 2FA dari Google. Kode OTP live akan muncul
              di bawah, dan 2FA yang sudah diisi otomatis terbaca di halaman Setor.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <a
                href="https://www.setorgmail.com/setor"
                className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-sky-500 to-blue-600 hover:from-sky-400 hover:to-blue-500 px-4 py-2.5 text-xs sm:text-sm font-bold text-white shadow-md shadow-sky-500/20 transition-all active:scale-[0.99]"
              >
                <Send className="size-4" />
                <span>Lanjut ke Setor</span>
              </a>
              <a
                href="https://www.setorgmail.com/"
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-black/40 px-4 py-2.5 text-xs sm:text-sm font-semibold text-zinc-200 hover:bg-white/5 hover:border-white/20 transition-all active:scale-[0.99]"
              >
                <ArrowLeft className="size-4" />
                <span>Kembali ke Beranda</span>
              </a>
            </div>
          </div>
        </Reveal>

        <Reveal delay={60} className="relative z-30">
          {isMounted ? (
            <TotpGeneratorCard
              mode={mode}
              candidateEmails={candidateEmails}
              accounts={totpAccounts}
              onAddAccount={handleAddTotpAccount}
              onRemoveAccount={handleRemoveTotpAccount}
              description="Pilih email hasil generate dan masukkan Secret Key 2FA dari Google. 2FA yang diisi di sini otomatis terbaca di halaman Setor."
            />
          ) : (
            <div className="rounded-3xl border border-white/10 bg-[#11131c]/90 p-4 sm:p-5 shadow-2xl">
              <p className="text-xs text-zinc-400 text-center py-6">
                Memuat Winter 2FA...
              </p>
            </div>
          )}
        </Reveal>
      </div>
      <div className="pb-28 sm:pb-16" aria-hidden="true" />
    </PageShell>
  );
}
